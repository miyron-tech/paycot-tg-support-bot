import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import Sqlite from 'better-sqlite3';
import { Config } from './config.js';
import type { ChatExport } from './core/export.js';
import type { Msg, Shift } from './core/metrics.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unknown',
    status_at INTEGER, proved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT,
    ignored INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS employees (
    user_id INTEGER PRIMARY KEY, shift_start INTEGER NOT NULL, shift_end INTEGER NOT NULL,
    days TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, role TEXT NOT NULL DEFAULT 'support',
    reachable INTEGER NOT NULL DEFAULT 0, reminded INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admins (username TEXT PRIMARY KEY, user_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
    chat_id INTEGER NOT NULL, id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    ts INTEGER NOT NULL, reply_to INTEGER, needs_reply INTEGER NOT NULL,
    PRIMARY KEY (chat_id, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL,
    token TEXT NOT NULL, previous TEXT, rotated INTEGER NOT NULL
);
`;
/** Так Telegram Desktop нумерует в экспорте сообщения группы до превращения в супергруппу. */
const MIGRATED_SHIFT = -1_000_000_000;

export interface User { id: number; name: string; username: string | null; ignored: number }
export const ROLES = ['support', 'kam', 'line2'] as const;
export type Role = (typeof ROLES)[number];
/** Смена без дней: коллега узнаётся и закрывает вопросы, но в среднее не входит. */
export const NO_SHIFT: Shift = { start: 0, end: 0, days: [] };
export interface Employee {
  shift: Shift;
  active: boolean;
  role: Role;
  /** Нажал Start: бот может писать ему в личку. */
  reachable: boolean;
  /** Начало смены, о которой уже напомнили. */
  reminded: number;
}
/**
 * ok: бот читает чат; blind: бот в чате, но сообщений не видит; lost: бота удалили;
 * absent: чат известен только по импорту; unknown: ещё не проверен.
 */
export type ChatStatus = 'ok' | 'blind' | 'lost' | 'absent' | 'unknown';
export interface Chat {
  id: number; title: string; messages: number; first: number | null; last: number | null;
  status: ChatStatus;
  /** Когда состояние изменилось. */
  statusAt: number | null;
  /** Сообщения приходят, хотя по настройкам не должны. */
  proved: boolean;
}
export interface Session { id: string; user_id: number; expires: number; token: string; previous: string | null; rotated: number }

/** Тексты сообщений не хранятся: только автор, время и признаки. */
@Injectable()
export class Database implements OnApplicationShutdown {
  private readonly db: Sqlite.Database;
  /** Растёт при каждом изменении данных, от которых зависит статистика. */
  version = 0;

  constructor(config: Config) {
    if (config.dbPath !== ':memory:') mkdirSync(dirname(config.dbPath), { recursive: true });
    this.db = new Sqlite(config.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    // Колонки, которых нет в базах прежних версий.
    for (const [table, name, type] of [
      ['employees', 'role', "TEXT NOT NULL DEFAULT 'support'"],
      ['employees', 'reachable', 'INTEGER NOT NULL DEFAULT 0'],
      ['employees', 'reminded', 'INTEGER NOT NULL DEFAULT 0'],
      ['chats', 'status', "TEXT NOT NULL DEFAULT 'unknown'"],
      ['chats', 'status_at', 'INTEGER'],
      ['chats', 'proved', 'INTEGER NOT NULL DEFAULT 0'],
    ]) {
      const columns = this.all<{ name: string }>(`PRAGMA table_info(${table})`);
      if (!columns.some((c) => c.name === name)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }

  onApplicationShutdown() {
    this.db.close();
  }

  private run(sql: string, ...args: unknown[]): number {
    this.version++;
    return this.db.prepare(sql).run(...args).changes;
  }

  private all<T>(sql: string, ...args: unknown[]): T[] {
    return this.db.prepare(sql).all(...args) as T[];
  }

  // --- сообщения ---
  addMessages(messages: Msg[]): number {
    this.version++;
    const insert = this.db.prepare('INSERT OR IGNORE INTO messages VALUES (?,?,?,?,?,?)');
    return this.db.transaction(() =>
      messages.reduce(
        (n, m) => n + insert.run(m.chatId, m.id, m.userId, m.ts, m.replyTo, Number(m.needsReply)).changes, 0),
    )();
  }

  saveExport(data: ChatExport): number {
    return this.db.transaction(() => {
      this.run('INSERT OR IGNORE INTO chats(id, title) VALUES (?,?)', data.chatId, data.title);
      const insert = this.db.prepare('INSERT OR IGNORE INTO users(id, name) VALUES (?,?)');
      for (const [id, name] of data.users) insert.run(id, name);
      return this.addMessages(data.messages);
    })();
  }

  messages(): Msg[] {
    const rows = this.db.prepare('SELECT chat_id, id, user_id, ts, reply_to, needs_reply FROM messages').raw().all();
    return (rows as number[][]).map(([chatId, id, userId, ts, replyTo, needs]) => (
      { chatId, id, userId, ts, replyTo, needsReply: Boolean(needs) }
    ));
  }

  hasWritten(chatId: number, userId: number): boolean {
    return this.all('SELECT 1 FROM messages WHERE chat_id=? AND user_id=? LIMIT 1', chatId, userId).length > 0;
  }

  // --- чаты ---
  upsertChat(id: number, title: string) {
    this.run('INSERT INTO chats(id, title) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title', id, title);
  }

  migrateChat(from: number, to: number) {
    this.db.transaction(() => {
      this.run(
        'UPDATE OR IGNORE messages SET chat_id=?, id=id+?, reply_to=reply_to+? WHERE chat_id=?',
        to, MIGRATED_SHIFT, MIGRATED_SHIFT, from,
      );
      this.run('DELETE FROM messages WHERE chat_id=?', from);
      this.run('UPDATE OR IGNORE chats SET id=? WHERE id=?', to, from);
      this.run('DELETE FROM chats WHERE id=?', from);
    })();
  }

  chats(): Chat[] {
    return this.all<Omit<Chat, 'proved'> & { proved: number }>(
      `SELECT c.id, c.title, COUNT(m.id) AS messages, MIN(m.ts) AS first, MAX(m.ts) AS last,
         c.status, c.status_at AS statusAt, c.proved
       FROM chats c LEFT JOIN messages m ON m.chat_id = c.id GROUP BY c.id ORDER BY last DESC, c.title`,
    ).map((c) => ({ ...c, proved: Boolean(c.proved) }));
  }

  // Состояние чата на статистику не влияет, поэтому version не растёт.
  chatStatus(id: number): ChatStatus | undefined {
    return this.all<{ status: ChatStatus }>('SELECT status FROM chats WHERE id=?', id)[0]?.status;
  }

  chatTitle(id: number): string {
    return this.all<{ title: string }>('SELECT title FROM chats WHERE id=?', id)[0]?.title ?? String(id);
  }

  setChatStatus(id: number, status: ChatStatus, at: number) {
    this.db.prepare('UPDATE chats SET status=?, status_at=? WHERE id=?').run(status, at, id);
  }

  setChatProved(id: number, proved: boolean) {
    this.db.prepare('UPDATE chats SET proved=? WHERE id=?').run(Number(proved), id);
  }

  // --- люди ---
  upsertUser(id: number, name: string, username: string | null = null) {
    if (username) this.claimEmployee(id, username);
    this.run(
      `INSERT INTO users(id, name, username) VALUES (?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, username=excluded.username`,
      id, name, username,
    );
  }

  /**
   * Бот не может узнать ID по нику, поэтому добавленный по нику сотрудник хранится под временным
   * отрицательным ID и получает настоящий, как только человек с этим ником напишет.
   */
  private claimEmployee(id: number, username: string) {
    const expected = this.findUsername(username, true);
    if (!expected || id < 0) return;
    this.db.transaction(() => {
      this.run('UPDATE OR IGNORE employees SET user_id=? WHERE user_id=?', id, expected.id);
      this.deleteEmployee(expected.id);
    })();
  }

  users(): Map<number, User> {
    return new Map(this.all<User>('SELECT * FROM users').map((u) => [u.id, u]));
  }

  /** Ник мог перейти к другому человеку: при неоднозначности не угадываем. */
  findUsername(username: string, expected = false): User | undefined {
    const rows = this.all<User>(
      `SELECT * FROM users WHERE username = ? COLLATE NOCASE AND id ${expected ? '<' : '>'} 0`, username,
    );
    return rows.length === 1 ? rows[0] : undefined;
  }

  setIgnored(id: number, ignored: boolean): boolean {
    return this.run('UPDATE users SET ignored=? WHERE id=?', Number(ignored), id) === 1;
  }

  // --- сотрудники ---
  setEmployee(id: number, shift: Shift) {
    this.run(
      `INSERT INTO employees(user_id, shift_start, shift_end, days) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
       shift_start=excluded.shift_start, shift_end=excluded.shift_end, days=excluded.days`,
      id, shift.start, shift.end, shift.days.join(''),
    );
  }

  /** Добавляет по нику. ID известен сразу, если бот уже видел человека. */
  addByUsername(username: string, shift: Shift): number {
    let id = (this.findUsername(username) ?? this.findUsername(username, true))?.id;
    if (id === undefined) {
      id = Math.min(0, ...this.users().keys()) - 1;
      this.upsertUser(id, `@${username}`, username);
    }
    this.setEmployee(id, shift);
    return id;
  }

  setRole(id: number, role: Role) {
    this.run('UPDATE employees SET role=? WHERE user_id=?', role, id);
  }

  setReachable(id: number, reachable: boolean) {
    this.run('UPDATE employees SET reachable=? WHERE user_id=?', Number(reachable), id);
  }

  setReminded(id: number, start: number) {
    this.run('UPDATE employees SET reminded=? WHERE user_id=?', start, id);
  }

  setActive(id: number, active: boolean) {
    this.run('UPDATE employees SET active=? WHERE user_id=?', Number(active), id);
  }

  deleteEmployee(id: number): boolean {
    if (id < 0) this.run('DELETE FROM users WHERE id=?', id);
    return this.run('DELETE FROM employees WHERE user_id=?', id) === 1;
  }

  employees(): Map<number, Employee> {
    const rows = this.all<{ user_id: number; shift_start: number; shift_end: number; days: string; active: number; role: Role; reachable: number; reminded: number }>(
      'SELECT * FROM employees',
    );
    return new Map(rows.map((r) => [
      r.user_id,
      {
        shift: { start: r.shift_start, end: r.shift_end, days: r.days.split('').map(Number) },
        active: Boolean(r.active), role: r.role, reachable: Boolean(r.reachable), reminded: r.reminded,
      },
    ]));
  }

  // --- админы, заданные по нику ---
  admins(): { username: string; user_id: number }[] {
    return this.all('SELECT * FROM admins');
  }

  /** false, если ник уже закреплён. */
  claimAdmin(username: string, id: number): boolean {
    if (this.admins().some((a) => a.username === username)) return false;
    return this.run('INSERT INTO admins VALUES (?,?)', username, id) === 1;
  }

  // --- сессии дашборда ---
  createSession(s: Session) {
    this.db.prepare('DELETE FROM sessions WHERE expires <= ?').run(s.rotated);
    this.db.prepare('INSERT INTO sessions VALUES (@id, @user_id, @expires, @token, @previous, @rotated)').run(s);
  }

  session(id: string): Session | undefined {
    return this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id) as Session | undefined;
  }

  rotateSession(id: string, token: string, now: number) {
    this.db.prepare('UPDATE sessions SET previous=token, token=?, rotated=? WHERE id=?').run(token, now, id);
  }

  deleteSession(id: string) {
    this.db.prepare('DELETE FROM sessions WHERE id=?').run(id);
  }
}
