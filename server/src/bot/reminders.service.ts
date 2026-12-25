import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { GrammyError } from 'grammy';
import { Config } from '../config.js';
import { clock, nextStart } from '../core/metrics.js';
import { Database, type Employee } from '../database.js';
import { StatsService } from '../stats.service.js';
import { BotService, duration, esc } from './bot.service.js';

const BEFORE = 15 * 60;
const CHECK_EVERY = 30_000;
const MAX_ROWS = 25;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** За 15 минут до смены пишет сотруднику, какие клиенты в его чатах ждут ответа. */
@Injectable()
export class RemindersService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Reminders');
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(
    private readonly config: Config,
    private readonly db: Database,
    private readonly stats: StatsService,
    private readonly bots: BotService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.token) this.timer = setInterval(() => void this.check(), CHECK_EVERY);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async check() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Math.floor(Date.now() / 1000);
      for (const [id, employee] of this.db.employees()) {
        if (!employee.active || !employee.reachable) continue;
        const start = nextStart(employee.shift, this.config.zone, now, BEFORE);
        if (start !== null && start !== employee.reminded) await this.remind(id, employee, start, now);
      }
    } catch (e) {
      this.log.error(String(e));
    } finally {
      this.busy = false;
    }
  }

  private async remind(id: number, { shift }: Employee, start: number, now: number) {
    const items = [];
    const mine = new Map<number, boolean>();
    for (const item of this.stats.waiting().items) {
      if (!mine.has(item.chatId)) mine.set(item.chatId, await this.isMember(item.chatId, id));
      if (mine.get(item.chatId)) items.push(item);
    }
    const rows = items.slice(0, MAX_ROWS).map((p) => {
      const chat = esc(cut(p.chat, 60));
      return `• ${p.link ? `<a href="${p.link}">${chat}</a>` : `<b>${chat}</b>`}: ${esc(cut(p.client, 40))} ждёт ${duration(now - p.asked)}`;
    });
    if (items.length > MAX_ROWS) rows.push(`… и ещё ${items.length - MAX_ROWS}`);
    const text = [
      `⏰ <b>Смена в ${clock(shift.start)}, через ${Math.max(1, Math.round((start - now) / 60))} мин</b>`,
      '',
      ...(rows.length ? [`Ждут ответа: ${items.length}`, ...rows] : ['✅ В ваших чатах никто не ждёт ответа.']),
    ].join('\n');
    try {
      await this.bots.bot.api.sendMessage(id, text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      this.db.setReminded(id, start);
    } catch (e) {
      // 403: сотрудник остановил бота. Прочее (сеть, лимиты) повторится при следующей проверке.
      if (e instanceof GrammyError && e.error_code === 403) this.db.setReachable(id, false);
      else this.log.warn(`Напоминание для ${id} не отправлено: ${String(e)}`);
    }
  }

  /** Состоит ли в чате. Если Telegram не ответил, судим по тому, писал ли человек там. */
  private async isMember(chatId: number, userId: number): Promise<boolean> {
    try {
      const member = await this.bots.bot.api.getChatMember(chatId, userId);
      return member.status === 'restricted' ? member.is_member : !['left', 'kicked'].includes(member.status);
    } catch {
      return this.db.hasWritten(chatId, userId);
    }
  }
}
