import { Injectable } from '@nestjs/common';
import { Admins } from './auth/admins.service.js';
import { Config } from './config.js';
import {
  type Answer, type Pending, type Stats, analyze, clock, coveredSeconds, onDuty, summarize,
} from './core/metrics.js';
import { isoDate } from './core/time.js';
import { Database, type Employee } from './database.js';

export const PERIODS = ['d', 'w', 'm', 'a'] as const;
export type Period = (typeof PERIODS)[number];
const DAYS: Record<Period, number | null> = { d: 1, w: 7, m: 30, a: null };

export interface Point { at: string; avg: number | null; count: number }
/** Ответы на вопросы, заданные в этот час суток, за все дни периода. */
export interface Hour extends Stats { hour: number }
export interface Row extends Stats { id: number; name: string }

const now = () => Math.floor(Date.now() / 1000);

@Injectable()
export class StatsService {
  private cache?: { version: number; answers: Answer[]; waiting: Pending[] };

  constructor(private readonly db: Database, private readonly config: Config, private readonly admins: Admins) {}

  /** Вся история, пересчитывается только после изменения данных. */
  private load() {
    if (this.cache?.version !== this.db.version) {
      const shifts = new Map([...this.db.employees()].map(([id, e]) => [id, e.shift]));
      // Админы, которые сами не сотрудники поддержки, клиентами не считаются.
      const ignored = this.admins.ids();
      for (const u of this.db.users().values()) if (u.ignored) ignored.add(u.id);
      this.cache = { version: this.db.version, ...analyze(this.db.messages(), shifts, this.config.zone, ignored) };
    }
    return this.cache;
  }

  /** Начало периода: полночь, для недели и месяца сегодняшний день входит в счёт. */
  private since(period: Period): number {
    const days = DAYS[period];
    return days === null ? 0 : this.config.zone.at(this.config.zone.day(now()) - days + 1, 0);
  }

  private answers(period: Period, only: Partial<Pick<Answer, 'clientId' | 'employeeId'>> = {}): Answer[] {
    const since = this.since(period);
    return this.load().answers.filter(
      (a) =>
        a.asked >= since &&
        (only.clientId === undefined || a.clientId === only.clientId) &&
        (only.employeeId === undefined || a.employeeId === only.employeeId),
    );
  }

  private group(answers: Answer[], key: 'clientId' | 'employeeId'): Row[] {
    const users = this.db.users();
    return [...Map.groupBy(answers, (a) => a[key])]
      .map(([id, list]) => ({ id, name: users.get(id)?.name ?? String(id), ...summarize(list) }))
      .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
  }

  /** Местный час, 0-23. */
  private hour(ts: number): number {
    return Math.floor(((ts + this.config.zone.offset(ts)) % 86400) / 3600);
  }

  private hours(answers: Answer[]): Hour[] {
    const groups = Map.groupBy(answers, (a) => this.hour(a.asked));
    return Array.from({ length: 24 }, (_, hour) => ({ hour, ...summarize(groups.get(hour) ?? []) }));
  }

  private details(answers: Answer[], period: Period) {
    return { stats: summarize(answers), series: this.series(answers, period), hours: this.hours(answers) };
  }

  /** График: сегодня по часам, до трёх месяцев по дням, дольше по месяцам. */
  private series(answers: Answer[], period: Period): Point[] {
    const { zone } = this.config;
    const today = zone.day(now());
    const keys: string[] = [];
    let key: (a: Answer) => string;
    if (period === 'd') {
      key = (a) => `${isoDate(zone.day(a.asked))}T${clock(this.hour(a.asked) * 60)}`;
      const hour = this.hour(now());
      for (let h = 0; h <= hour; h++) keys.push(`${isoDate(today)}T${clock(h * 60)}`);
    } else {
      if (!answers.length) return [];
      const first = DAYS[period] === null
        ? answers.reduce((min, a) => Math.min(min, zone.day(a.asked)), today)
        : today - DAYS[period] + 1;
      const length = today - first > 92 ? 7 : 10;
      key = (a) => isoDate(zone.day(a.asked)).slice(0, length);
      for (let day = first; day <= today; day++) {
        const k = isoDate(day).slice(0, length);
        if (keys.at(-1) !== k) keys.push(k);
      }
    }
    const groups = Map.groupBy(answers, key);
    return keys.map((at) => {
      const { avg, count } = summarize(groups.get(at) ?? []);
      return { at, avg, count };
    });
  }

  overview(period: Period) {
    const answers = this.answers(period);
    const days = DAYS[period];
    // Прошлый такой же отрезок до этого же времени суток, чтобы неполный день не сравнивался с полным.
    const previous = days === null
      ? null
      : summarize(this.load().answers.filter(
        (a) => a.asked >= this.since(period) - days * 86400 && a.asked < now() - days * 86400,
      ));
    return {
      ...this.details(answers, period),
      previous,
      employees: this.group(answers, 'employeeId').reverse(),
      slowest: this.group(answers, 'clientId').filter((r) => r.avg !== null).slice(0, 5),
      waiting: this.load().waiting.length,
      duty: this.duty(),
      hasEmployees: this.db.employees().size > 0,
    };
  }

  private active(): Map<number, Employee> {
    return new Map([...this.db.employees()].filter(([, e]) => e.active));
  }

  duty() {
    const users = this.db.users();
    const at = now();
    const { ids, start } = onDuty(new Map([...this.active()].map(([id, e]) => [id, e.shift])), this.config.zone, at);
    return { now: start !== null && start <= at, start, people: ids.map((id) => ({ id, name: users.get(id)?.name ?? String(id) })) };
  }

  waiting() {
    const { zone } = this.config;
    const shifts = [...this.active().values()].map((e) => e.shift);
    const users = this.db.users();
    const chats = new Map(this.db.chats().map((c) => [c.id, c.title]));
    const at = now();
    const covered = coveredSeconds(shifts, zone, at, at + 1) > 0;
    return {
      onShift: covered,
      items: this.load().waiting.map((p) => ({
        chatId: p.chatId,
        clientId: p.clientId,
        client: users.get(p.clientId)?.name ?? String(p.clientId),
        chat: chats.get(p.chatId) ?? String(p.chatId),
        asked: p.asked,
        /** Только время, когда на смене был хоть кто-то. */
        seconds: coveredSeconds(shifts, zone, p.asked, at),
        // Ссылки на сообщения есть только у супергрупп.
        link: p.chatId < -1e12 && p.messageId > 0 ? `https://t.me/c/${-p.chatId - 1e12}/${p.messageId}` : null,
      })),
    };
  }

  employees(period: Period) {
    const users = this.db.users();
    const stats = new Map(this.group(this.answers(period), 'employeeId').map((r) => [r.id, r]));
    const at = now();
    return [...this.db.employees()]
      .map(([id, { shift, active, role, reachable }]) => ({
        id,
        name: users.get(id)?.name ?? String(id),
        username: users.get(id)?.username ?? null,
        role,
        reachable,
        shift,
        active,
        onShift: active && coveredSeconds([shift], this.config.zone, at, at + 1) > 0,
        stats: stats.get(id) ?? summarize([]),
      }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'ru'));
  }

  employee(id: number, period: Period) {
    const answers = this.answers(period, { employeeId: id });
    return { ...this.details(answers, period), rows: this.group(answers, 'clientId') };
  }

  clients(period: Period) {
    return this.group(this.answers(period), 'clientId');
  }

  client(id: number, period: Period) {
    const answers = this.answers(period, { clientId: id });
    return { ...this.details(answers, period), rows: this.group(answers, 'employeeId') };
  }
}
