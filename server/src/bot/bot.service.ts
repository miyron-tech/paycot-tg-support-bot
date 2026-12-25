import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Bot, type Context, GrammyError, InlineKeyboard, Keyboard } from 'grammy';
import type { Message, User } from 'grammy/types';
import { USERNAME } from '../api/dto.js';
import { Admins } from '../auth/admins.service.js';
import { AuthService } from '../auth/auth.service.js';
import { Config } from '../config.js';
import { ImportFailed, parseExport } from '../core/export.js';
import { type Stats, needsReply, parseShift, shiftText } from '../core/metrics.js';
import { Database } from '../database.js';
import { StatsService } from '../stats.service.js';
import { ChatStatuses } from './chat-status.js';

const MAX_FILE = 20 * 1024 * 1024; // ограничение Bot API на скачивание

const HELP =
  'Слежу за скоростью ответов поддержки.\n\n' +
  '/login: войти в дашборд\n/stats: статистика за 7 дней\n/wait: кто ждёт ответа\n' +
  '/add: добавить сотрудника\n/id: мой Telegram ID\n\n' +
  'Чтобы загрузить прошлую переписку, пришлите сюда экспорт чата.';
const IMPORT_HELP =
  '📥 <b>Импорт прошлых сообщений</b>\n\n' +
  'Telegram не показывает ботам сообщения, отправленные до их добавления в чат, поэтому историю нужно выгрузить:\n\n' +
  '1. Откройте чат в Telegram Desktop\n2. ⋮ → «Экспорт истории чата»\n' +
  '3. Снимите все галочки с медиа, формат: <b>JSON</b>\n' +
  '4. Пришлите мне файл <code>result.json</code> или zip с ним (до 20 МБ, через дашборд до 100 МБ)\n\n' +
  'Повторный импорт безопасен: дубли не появятся.';
const SHIFT_HELP =
  'Пришлите время смены, например:\n' +
  '<code>09:00-18:00</code>\n<code>09:00-18:00 пн-пт</code>\n<code>22:00-06:00 пн,ср,пт</code>';

/** Что считается сообщением человека. Остальное (вход в чат, закрепление и т. п.) служебное. */
const CONTENT = [
  'text', 'photo', 'video', 'document', 'voice', 'video_note', 'audio', 'animation', 'sticker', 'location', 'venue',
  'contact', 'poll', 'dice', 'story', 'paid_media', 'checklist', 'game',
] as const satisfies (keyof Message)[];

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fullName = (u: { first_name?: string; last_name?: string }) => [u.first_name, u.last_name].filter(Boolean).join(' ');

export function duration(seconds: number | null): string {
  if (seconds === null) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s} сек`;
  if (s < 3600) return `${Math.floor(s / 60)} мин${s < 600 && s % 60 ? ` ${s % 60} сек` : ''}`;
  if (s < 86400) return `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин`;
  return `${Math.floor(s / 86400)} д ${Math.floor((s % 86400) / 3600)} ч`;
}

const statsText = (s: Stats) =>
  `Среднее время ответа: <b>${duration(s.avg)}</b>\nМедиана: ${duration(s.median)}\nМаксимум: ${duration(s.max)}\n` +
  `Ответов: ${s.count}${s.offShift ? `\nОтветов вне смены (не в среднем): ${s.offShift}` : ''}`;

/** who: ID или ник человека, которого бот ещё не видел. */
type Step = { step: 'user' } | { step: 'shift'; who: number | string };

@Injectable()
export class BotService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Bot');
  readonly bot: Bot;
  readonly chats: ChatStatuses;
  /** Незаконченное добавление сотрудника, по ID админа. */
  private readonly steps = new Map<number, Step>();

  constructor(
    private readonly config: Config,
    private readonly db: Database,
    private readonly stats: StatsService,
    private readonly auth: AuthService,
    private readonly admins: Admins,
  ) {
    this.bot = new Bot(config.token || '0:test');
    this.chats = new ChatStatuses(this.bot, db, admins);
    this.bot.catch(({ error, ctx }) => this.log.error(`Обновление ${ctx.update.update_id}: ${String(error)}`));
    this.bot.use((ctx, next) => {
      if (ctx.from && !ctx.from.is_bot) this.admins.recognize(ctx.from.id, ctx.from.username);
      return next();
    });
    this.groups();
    this.privateChat();
  }

  get username(): string | null {
    return this.bot.isInited() ? (this.bot.botInfo.username ?? null) : null;
  }

  onApplicationBootstrap() {
    if (!this.config.token) return;
    // Не ждём Telegram: дашборд должен открыться и без него.
    void this.run().catch((e: unknown) => {
      this.log.fatal(`Бот остановлен: ${e instanceof GrammyError ? e.description : String(e)}`);
      process.exit(1);
    });
  }

  async onApplicationShutdown() {
    this.chats.stop();
    if (this.bot.isRunning()) await this.bot.stop();
  }

  private async run() {
    await this.bot.init();
    this.chats.start();
    if (!this.bot.botInfo.can_read_all_group_messages) {
      this.log.warn(
        'Включён Privacy Mode: бот видит не все сообщения групп. Выключите его в @BotFather ' +
          '(/setprivacy → Disable) и заново добавьте бота в чаты.',
      );
    }
    await this.bot.api.setMyCommands(
      [
        { command: 'login', description: 'Войти в дашборд' },
        { command: 'stats', description: 'Статистика за 7 дней' },
        { command: 'wait', description: 'Кто ждёт ответа' },
        { command: 'add', description: 'Добавить сотрудника' },
        { command: 'id', description: 'Мой Telegram ID' },
      ],
      { scope: { type: 'all_private_chats' } },
    );
    await this.bot.start({
      allowed_updates: ['message', 'my_chat_member'],
      onStart: (me) => this.log.log(`Бот @${me.username} запущен`),
    });
  }

  // ---------- группы: молча собираем сообщения ----------
  private groups() {
    const groups = this.bot.chatType(['group', 'supergroup']);

    groups.on('message:migrate_to_chat_id', (ctx) => {
      this.db.migrateChat(ctx.chat.id, ctx.message.migrate_to_chat_id);
    });

    groups.on('message', async (ctx) => {
      const m = ctx.message;
      // Служебные события, боты, каналы и анонимные админы не учитываются.
      if (!m.from || m.from.is_bot || m.sender_chat || !CONTENT.some((key) => m[key] !== undefined)) return;
      this.db.upsertChat(m.chat.id, m.chat.title);
      this.db.upsertUser(m.from.id, fullName(m.from), m.from.username ?? null);
      this.db.addMessages([{
        chatId: m.chat.id,
        id: m.message_id,
        userId: m.from.id,
        ts: m.date,
        replyTo: m.reply_to_message?.message_id ?? null,
        needsReply: needsReply(m.text ?? m.caption, Boolean(m.sticker)),
      }]);
      await this.chats.saw(m);
    });

    groups.on('my_chat_member', async (ctx) => {
      const { old_chat_member: old, new_chat_member: fresh, from, chat } = ctx.myChatMember;
      const joined = ['left', 'kicked'].includes(old.status) && ['member', 'administrator', 'restricted'].includes(fresh.status);
      if (joined && !this.admins.has(from.id)) {
        this.log.warn(`Бота добавил не админ ${from.id}, выхожу из ${chat.id}`);
        await ctx.leaveChat();
        return;
      }
      if (joined) this.db.upsertChat(chat.id, chat.title ?? String(chat.id));
      await this.chats.changed(ctx.myChatMember, joined, IMPORT_HELP);
    });
  }

  // ---------- личка: только админы ----------
  private privateChat() {
    const chat = this.bot.chatType('private');
    chat.command('id', (ctx) => ctx.reply(`Ваш ID: <code>${ctx.from.id}</code>`, { parse_mode: 'HTML' }));

    const admin = chat.filter((ctx) => this.admins.has(ctx.from.id));
    admin.use((ctx, next) => {
      this.db.upsertUser(ctx.from.id, fullName(ctx.from), ctx.from.username ?? null);
      this.db.setReachable(ctx.from.id, true);
      return next();
    });
    admin.command(['start', 'cancel', 'help'], async (ctx) => {
      this.steps.delete(ctx.from.id);
      await ctx.reply(HELP, { reply_markup: { remove_keyboard: true } });
    });
    admin.command('login', async (ctx) => {
      const code = this.auth.issueCode(ctx.from.id);
      const url = this.config.dashboardUrl;
      // Telegram принимает в кнопках только публичные адреса. Код после # не попадает в логи серверов.
      const button = this.config.secureCookie
        ? { reply_markup: new InlineKeyboard().url('Открыть дашборд', `${url}/login#${code}`) }
        : {};
      await ctx.reply(
        `Код для входа: <code>${code.slice(0, 4)}-${code.slice(4)}</code>\nДашборд: ${url}\n\n` +
          'Код одноразовый, действует 5 минут. Никому его не пересылайте.',
        { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...button },
      );
    });
    admin.command('stats', async (ctx) => {
      const { stats, employees, waiting } = this.stats.overview('w');
      const rows = employees.slice(0, 40).map((e) => `• ${esc(e.name)}: ${duration(e.avg)} (${e.count} отв.)`);
      await ctx.reply(
        [`📊 <b>За 7 дней</b>`, statsText(stats), ...(rows.length ? ['', ...rows] : []), `\n⏳ Ждут ответа: ${waiting}`].join('\n'),
        { parse_mode: 'HTML' },
      );
    });
    admin.command('wait', async (ctx) => {
      const { items, onShift } = this.stats.waiting();
      if (!items.length) return ctx.reply('✅ Все клиенты получили ответ.');
      const rows = items.slice(0, 30).map((p) => {
        const time = p.seconds || onShift ? duration(p.seconds) : 'ждёт начала смены';
        return `• ${p.link ? `<a href="${p.link}">${esc(p.client)}</a>` : esc(p.client)} (${esc(p.chat.slice(0, 60))}): ${time}`;
      });
      if (items.length > 30) rows.push(`… и ещё ${items.length - 30}`);
      await ctx.reply([`⏳ <b>Ждут ответа: ${items.length}</b>`, ...rows].join('\n'), {
        parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      });
    });
    admin.command('add', async (ctx) => {
      this.steps.set(ctx.from.id, { step: 'user' });
      await ctx.reply(
        'Выберите сотрудника кнопкой ниже, перешлите его сообщение, пришлите @ник или числовой ID.\n/cancel: отмена',
        {
          reply_markup: new Keyboard()
            .requestUsers('👤 Выбрать сотрудника', 1, {
              user_is_bot: false, max_quantity: 1, request_name: true, request_username: true,
            })
            .resized(),
        },
      );
    });
    admin.on('message', async (ctx) => {
      const step = this.steps.get(ctx.from.id);
      if (step?.step === 'user') return this.gotUser(ctx, ctx.message);
      if (step?.step === 'shift') return this.gotShift(ctx, step.who, ctx.message.text ?? '');
      if (ctx.message.document) return this.gotFile(ctx, ctx.message.document.file_size ?? 0);
      await ctx.reply(HELP);
    });

    // Сотрудник без прав админа: Start разрешает боту писать ему напоминания. Остальным бот не отвечает.
    chat.command('start', async (ctx) => {
      const { id, username } = ctx.from;
      if (this.db.employees().has(id) || (username && this.db.findUsername(username, true))) {
        this.db.upsertUser(id, fullName(ctx.from), username ?? null);
      }
      const employee = this.db.employees().get(id);
      if (!employee?.active) return;
      this.db.setReachable(id, true);
      const { shift } = employee;
      await ctx.reply(
        '✅ Готово. За 15 минут до смены пришлю, какие клиенты в ваших чатах ждут ответа и сколько.\n\n' +
          (shift.days.length ? `Ваша смена: ${shiftText(shift)} (${this.config.zone.name}).` : 'Смена пока не задана, её укажет администратор.'),
      );
    });
  }

  private async gotUser(ctx: Context, m: Message) {
    let user: { id: number; name: string; username: string | null } | undefined;
    const known = this.db.users();
    const fromTelegram = (id: number, u: Partial<User>) =>
      ({ id, name: fullName(u) || known.get(id)?.name || String(id), username: u.username ?? null });

    if (m.users_shared) {
      const [u] = m.users_shared.users;
      user = fromTelegram(u.user_id, u);
    } else if (m.forward_origin?.type === 'user') {
      if (m.forward_origin.sender_user.is_bot) return ctx.reply('Это бот, а нужен человек.');
      user = fromTelegram(m.forward_origin.sender_user.id, m.forward_origin.sender_user);
    } else if (m.text && /^\d{1,15}$/.test(m.text)) {
      user = known.get(Number(m.text)) ?? { id: Number(m.text), name: m.text, username: null };
    } else if (m.text?.startsWith('@')) {
      user = this.db.findUsername(m.text.slice(1).trim());
      const username = m.text.slice(1).trim();
      if (!user && USERNAME.test(username)) return this.askShift(ctx, username);
    }
    if (!user) {
      return ctx.reply(
        'Не удалось определить пользователя. Если он скрыл аккаунт при пересылке, выберите его кнопкой или пришлите числовой ID.',
      );
    }
    this.db.upsertUser(user.id, user.name, user.username);
    return this.askShift(ctx, user.id);
  }

  private async askShift(ctx: Context, who: number | string) {
    this.steps.set(ctx.from!.id, { step: 'shift', who });
    await ctx.reply(SHIFT_HELP, { parse_mode: 'HTML', reply_markup: { remove_keyboard: true } });
  }

  private async gotShift(ctx: Context, who: number | string, text: string) {
    try {
      const shift = parseShift(text);
      const id = typeof who === 'string' ? this.db.addByUsername(who, shift) : who;
      this.db.setEmployee(id, shift);
      this.steps.delete(ctx.from!.id);
      await ctx.reply(
        `✅ Сохранено. Смена: ${shiftText(shift)} (${this.config.zone.name}).\n` +
          (id < 0 ? `Узнаю @${who} по нику, когда он напишет в чат. ` : 'Вся собранная история пересчитана с этой сменой. ') +
          'Изменить смену можно в дашборде: /login',
      );
    } catch (e) {
      if (e instanceof GrammyError) throw e;
      await ctx.reply(`${(e as Error).message}.\n\n${SHIFT_HELP}`, { parse_mode: 'HTML' });
    }
  }

  private async gotFile(ctx: Context, size: number) {
    if (size > MAX_FILE) {
      return ctx.reply('Файл больше 20 МБ, боту его не скачать. Загрузите его в дашборде, раздел «Чаты»: /login');
    }
    await ctx.reply('Обрабатываю…');
    const { file_path } = await ctx.getFile();
    const response = await fetch(`https://api.telegram.org/file/bot${this.bot.token}/${file_path}`);
    if (!response.ok) return ctx.reply('❌ Telegram не отдал файл, пришлите его ещё раз.');
    try {
      const data = parseExport(new Uint8Array(await response.arrayBuffer()));
      const added = this.db.saveExport(data);
      const hint = this.db.employees().size ? '' : '\n\nТеперь добавьте сотрудников: /add. Статистика посчитается сразу.';
      await ctx.reply(`✅ Импорт завершён. Новых сообщений: ${added} из ${data.messages.length}.${hint}`);
    } catch (e) {
      if (!(e instanceof ImportFailed)) throw e;
      await ctx.reply(`❌ ${e.message}`);
    }
  }
}
