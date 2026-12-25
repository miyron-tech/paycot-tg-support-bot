import { Logger } from '@nestjs/common';
import { type Bot, GrammyError } from 'grammy';
import type { ChatMember, ChatMemberUpdated, Message, User } from 'grammy/types';
import type { Admins } from '../auth/admins.service.js';
import type { Database, ChatStatus as Status } from '../database.js';

const CHECK_EVERY = 5 * 60_000;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const isMember = (m: ChatMember) => (m.status === 'restricted' ? m.is_member : !['left', 'kicked'].includes(m.status));
const isAdmin = (m: ChatMember) => m.status === 'administrator' || m.status === 'creator';

/** Видит ли бот сообщения в каждом чате. При изменении пишет админам, что случилось и что делать. */
export class ChatStatuses {
  private readonly log = new Logger('Chats');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  /** Privacy Mode выключен: бот видит все сообщения, не будучи администратором чата. */
  private readsAll = false;

  constructor(private readonly bot: Bot, private readonly db: Database, private readonly admins: Admins) {}

  start() {
    const check = () => void this.check().catch((e: unknown) => this.log.warn(`Чаты не проверены: ${String(e)}`));
    this.timer = setInterval(check, CHECK_EVERY);
    check();
  }

  stop() {
    clearInterval(this.timer);
  }

  /** Обычное сообщение доказывает, что бот читает чат. */
  async saw(m: Message) {
    const me = this.bot.botInfo;
    // Это Telegram присылает боту и без доступа к переписке.
    const addressed = m.reply_to_message?.from?.id === me.id || m.via_bot?.id === me.id ||
      [...(m.entities ?? []), ...(m.caption_entities ?? [])].some((e) => ['bot_command', 'mention', 'text_mention'].includes(e.type));
    if (addressed) return;
    // Доказательство запоминаем, только если настройка говорит обратное, иначе проверка будет спорить с фактами.
    if (!this.readsAll) this.db.setChatProved(m.chat.id, true);
    await this.set(m.chat.id, 'ok');
  }

  /** Бота добавили, удалили или изменили ему права. extra: дополнение для того, кто это сделал. */
  async changed({ chat, from, new_chat_member: member }: ChatMemberUpdated, joined: boolean, extra = '') {
    const before = this.db.chatStatus(chat.id);
    if (!before) return;
    this.db.setChatProved(chat.id, false);
    if (!isMember(member)) return this.set(chat.id, 'lost', { from });
    await this.loadMe().catch((e: unknown) => this.log.warn(String(e)));
    await this.set(chat.id, this.judge(member, joined ? 'unknown' : before, false), { from, joined, extra });
  }

  /** Сверяет все чаты с Telegram. Одновременные вызовы ждут одну проверку. */
  check(): Promise<void> {
    this.running ??= this.checkAll().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async checkAll() {
    const me = await this.loadMe();
    for (const { id, status: before, proved } of this.db.chats()) {
      let status: Status;
      try {
        const member = await this.bot.api.getChatMember(id, me.id);
        status = isMember(member) ? this.judge(member, before, proved) : 'lost';
      } catch (e) {
        if (!(e instanceof GrammyError)) throw e;
        if (e.parameters.migrate_to_chat_id) {
          this.db.migrateChat(id, e.parameters.migrate_to_chat_id);
          continue;
        }
        const gone = e.error_code === 403 || (e.error_code === 400 && /not found|not a member|PARTICIPANT_ID_INVALID/i.test(e.description));
        if (!gone) {
          this.log.warn(`Чат ${id} не проверен: ${e.description}`);
          continue;
        }
        status = 'lost';
      }
      // Пока ждали ответа, могло прийти событие: оно свежее.
      if (this.db.chatStatus(id) === before) await this.set(id, status);
    }
  }

  private async loadMe() {
    const me = await this.bot.api.getMe();
    this.readsAll = me.can_read_all_group_messages;
    return me;
  }

  private judge(member: ChatMember, before: Status, proved: boolean): Status {
    if (isAdmin(member)) return 'ok';
    // Выключенный Privacy Mode действует только после повторного добавления, поэтому blind сам не проходит.
    if (this.readsAll) return before === 'blind' ? 'blind' : 'ok';
    return proved ? 'ok' : 'blind';
  }

  private async set(id: number, next: Status, by: { from?: User; joined?: boolean; extra?: string } = {}) {
    const before = this.db.chatStatus(id);
    if (!before) return;
    // Чат известен только по импорту: бота в нём и не было.
    const status = next === 'lost' && (before === 'unknown' || before === 'absent') ? 'absent' : next;
    if (status !== before) this.db.setChatStatus(id, status, Math.floor(Date.now() / 1000));
    const news = status !== before && status !== 'absent' && (before !== 'unknown' || status === 'blind');
    if (!news && !by.joined) return;
    const text = this.text(esc(this.db.chatTitle(id)), status, by.from);
    for (const admin of this.admins.ids()) {
      await this.bot.api
        .sendMessage(admin, admin === by.from?.id && by.extra ? `${text}\n\n${by.extra}` : text, { parse_mode: 'HTML' })
        .catch((e: unknown) => this.log.log(`Админ ${admin} не получил уведомление: ${String(e)}`));
    }
  }

  private text(title: string, status: Status, from?: User): string {
    const me = `@${this.bot.botInfo.username}`;
    const who = from ? ` Кто: ${esc([from.first_name, from.last_name].filter(Boolean).join(' '))}${from.username ? ` (@${from.username})` : ''}.` : '';
    if (status === 'ok') return `✅ <b>Бот читает чат «${title}»</b>\nНовые сообщения учитываются. Делать ничего не нужно.`;
    if (status === 'blind') {
      return `⚠️ <b>Бот в чате «${title}», но не видит сообщения</b>\nВремя ответа в этом чате не считается.${who}\n\n` +
        `<b>Что делать, проще всего:</b>\nНазначьте ${me} администратором чата. Особые права ему не нужны.\n\n` +
        `<b>Или так, сразу для всех новых чатов:</b>\n1. Откройте @BotFather, команда /setprivacy\n2. Выберите ${me} и нажмите Disable\n` +
        '3. Удалите бота из чата и добавьте снова, иначе настройка не подействует\n\n' +
        'Пропущенные сообщения можно вернуть: загрузите экспорт чата в дашборде, раздел «Чаты».';
    }
    return `⛔️ <b>Бота больше нет в чате «${title}»</b>\nНовые сообщения не учитываются, собранная статистика сохранена.${who}\n\n` +
      '<b>Если чат закрыт:</b> ничего делать не нужно.\n\n' +
      `<b>Если удалили по ошибке:</b>\n1. Добавьте ${me} в чат снова. Это должен сделать админ бота, иначе бот сам выйдет\n` +
      '2. Если не добавляется, уберите его из удалённых пользователей в настройках чата\n' +
      '3. Загрузите экспорт чата в дашборде, раздел «Чаты», чтобы вернуть пропущенные сообщения';
  }
}
