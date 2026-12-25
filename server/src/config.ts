import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Zone } from './core/time.js';

const ROOT = resolve(import.meta.dirname, '../..');

export class Config {
  token = '';
  adminIds = new Set<number>();
  /** В нижнем регистре, без @. */
  adminUsernames = new Set<string>();
  zone = new Zone('Asia/Almaty');
  dbPath = ':memory:';
  jwtSecret = randomBytes(32).toString('hex');
  /** Адрес дашборда для кнопки входа в боте. */
  dashboardUrl = 'http://localhost:8080';
  host = '127.0.0.1';
  port = 8080;
  webDir = resolve(ROOT, 'web/dist');

  /** Cookie только по HTTPS везде, кроме локального запуска. */
  get secureCookie(): boolean {
    return this.dashboardUrl.startsWith('https://');
  }
}

export function loadConfig(): Config {
  const file = resolve(ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const env = (name: string) => process.env[name]?.trim() ?? '';
  const config = new Config();

  config.token = env('BOT_TOKEN');
  if (!config.token) throw new Error('Не задан BOT_TOKEN в .env');
  const ids = env('ADMIN_IDS').split(',').map((x) => x.trim()).filter(Boolean);
  if (ids.some((x) => !/^\d+$/.test(x))) throw new Error('ADMIN_IDS должен содержать числовые ID через запятую');
  config.adminIds = new Set(ids.map(Number));
  const names = env('ADMIN_USERNAMES').split(',').map((x) => x.trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
  if (names.some((x) => !/^[a-z]\w{3,31}$/.test(x))) throw new Error('ADMIN_USERNAMES должен содержать ники Telegram через запятую');
  config.adminUsernames = new Set(names);
  config.jwtSecret = env('JWT_SECRET');
  if (config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET в .env должен быть не короче 32 символов: openssl rand -hex 32');
  }
  if (env('TIMEZONE')) config.zone = new Zone(env('TIMEZONE'));
  config.dbPath = resolve(ROOT, env('DB_PATH') || 'data/bot.db');
  if (env('DASHBOARD_URL')) config.dashboardUrl = env('DASHBOARD_URL').replace(/\/+$/, '');
  if (env('HOST')) config.host = env('HOST');
  if (env('PORT')) config.port = Number(env('PORT'));
  return config;
}
