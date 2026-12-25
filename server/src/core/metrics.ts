/** Расчёт времени ответа. Чистые функции без Telegram и базы. */
import { Zone, weekday } from './time.js';

export const DAY_NAMES = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

export interface Shift {
  /** Минуты от полуночи. */
  start: number;
  /** end <= start: смена заканчивается на следующий день. */
  end: number;
  /** Дни, в которые смена НАЧИНАЕТСЯ, 0 = понедельник, по возрастанию. */
  days: number[];
}

export interface Msg {
  chatId: number;
  id: number;
  userId: number;
  ts: number;
  replyTo: number | null;
  needsReply: boolean;
}

export interface Answer {
  chatId: number;
  clientId: number;
  employeeId: number;
  asked: number;
  answered: number;
  /** null: и вопрос, и ответ вне смены, в среднее не входит. */
  seconds: number | null;
}

export interface Pending {
  chatId: number;
  messageId: number;
  clientId: number;
  asked: number;
}

export interface Stats {
  count: number;
  offShift: number;
  avg: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
}

type Interval = [start: number, end: number];

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

export function shiftText(shift: Shift): string {
  const text = `${clock(shift.start)}–${clock(shift.end)}`;
  const { days } = shift;
  if (days.length === 7) return `${text}, ежедневно`;
  const range = days.length > 2 && days.at(-1)! - days[0] === days.length - 1;
  return `${text}, ${range ? `${DAY_NAMES[days[0]]}-${DAY_NAMES[days.at(-1)!]}` : days.map((d) => DAY_NAMES[d]).join(',')}`;
}

/** «09:00-18:00», «9-18 пн-пт», «22:00-06:00 пн,ср,пт». Бросает Error с текстом для человека. */
export function parseShift(text: string): Shift {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?(?:[\s,]+(\S.*))?$/.exec(text.trim().toLowerCase());
  if (!m) throw new Error('Не понял формат');
  const [h1, m1, rawH2, m2] = m.slice(1, 5).map((x) => Number(x ?? 0));
  const h2 = rawH2 === 24 && m2 === 0 ? 0 : rawH2;
  if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) throw new Error('Такого времени не бывает');
  const days = new Set<number>();
  for (const part of (m[5] ?? '').replace(/\s*[-–—]\s*/g, '-').split(/[\s,]+/)) {
    if (!part || part === 'ежедневно') continue;
    const ends = part.split('-').map((name) => DAY_NAMES.indexOf(name));
    if (ends.length > 2 || ends.includes(-1)) throw new Error('Не понял дни недели');
    const [from, to] = [ends[0], ends.at(-1)!];
    for (let i = 0; i <= (to - from + 7) % 7; i++) days.add((from + i) % 7);
  }
  return {
    start: h1 * 60 + m1,
    end: h2 * 60 + m2,
    days: days.size ? [...days].sort((a, b) => a - b) : [0, 1, 2, 3, 4, 5, 6],
  };
}

/** Части смен, попавшие в интервал [start, end). */
export function shiftIntervals(shift: Shift, zone: Zone, start: number, end: number): Interval[] {
  const out: Interval[] = [];
  const last = zone.day(end);
  for (let day = zone.day(start) - 1; day <= last; day++) {
    if (!shift.days.includes(weekday(day))) continue;
    const s = Math.max(zone.at(day, shift.start), start);
    const e = Math.min(zone.at(shift.end <= shift.start ? day + 1 : day, shift.end), end);
    if (s < e) out.push([s, e]);
  }
  return out;
}

/** Начало смены, до которого осталось не больше `within` секунд. */
export function nextStart(shift: Shift, zone: Zone, now: number, within: number): number | null {
  const today = zone.day(now);
  for (const day of [today, today + 1]) {
    const start = zone.at(day, shift.start);
    if (shift.days.includes(weekday(day)) && start > now && start - now <= within) return start;
  }
  return null;
}

/** Сколько секунд интервала попало в смены. Окна между сменами не считаются. */
export const workSeconds = (shift: Shift, zone: Zone, start: number, end: number) =>
  shiftIntervals(shift, zone, start, end).reduce((sum, [s, e]) => sum + e - s, 0);

/** То же для нескольких сотрудников: время, когда на смене был хоть кто-то. */
export function coveredSeconds(shifts: Shift[], zone: Zone, start: number, end: number): number {
  let [total, reached] = [0, start];
  const all = shifts.flatMap((shift) => shiftIntervals(shift, zone, start, end)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [s, e] of all) {
    total += Math.max(0, e - Math.max(s, reached));
    reached = Math.max(reached, e);
  }
  return total;
}

/** Время ответа в секундах смены ответившего. null: и вопрос, и ответ вне смены. */
export function responseSeconds(shift: Shift, zone: Zone, asked: number, answered: number): number | null {
  const seconds = workSeconds(shift, zone, asked, answered);
  return seconds === 0 && !workSeconds(shift, zone, asked, asked + 1) ? null : seconds;
}

/** Кто на смене сейчас. Если никого, то те, чья смена начнётся раньше всех, и время её начала. */
export function onDuty(shifts: Map<number, Shift>, zone: Zone, now: number): { ids: number[]; start: number | null } {
  const starts = new Map<number, number>();
  for (const [id, shift] of shifts) {
    const [next] = shiftIntervals(shift, zone, now, now + 8 * 86400);
    if (next) starts.set(id, next[0]);
  }
  if (!starts.size) return { ids: [], start: null };
  const start = Math.min(...starts.values());
  return { ids: [...starts].filter(([, s]) => s === start).map(([id]) => id), start };
}

/**
 * Сопоставляет вопросы клиентов с ответами поддержки.
 *
 * Ожидание начинается с первого неотвеченного сообщения клиента. Ответ через reply закрывает
 * вопрос только того клиента, которому отвечают. Сообщение без reply закрывает вопросы всех
 * ожидающих клиентов чата.
 */
export function analyze(
  messages: Msg[],
  employees: Map<number, Shift>,
  zone: Zone,
  ignored: Set<number> = new Set(),
): { answers: Answer[]; waiting: Pending[] } {
  const chats = new Map<number, Msg[]>();
  for (const m of messages) {
    const list = chats.get(m.chatId);
    if (list) list.push(m);
    else chats.set(m.chatId, [m]);
  }
  const answers: Answer[] = [];
  const waiting: Pending[] = [];
  for (const [chatId, list] of chats) {
    list.sort((a, b) => a.ts - b.ts || a.id - b.id);
    const authors = new Map(list.map((m) => [m.id, m.userId]));
    const pending = new Map<number, Msg>();
    for (const m of list) {
      const shift = employees.get(m.userId);
      if (!shift) {
        if (m.needsReply && !ignored.has(m.userId) && !pending.has(m.userId)) pending.set(m.userId, m);
        continue;
      }
      const target = m.replyTo === null ? undefined : authors.get(m.replyTo);
      const toAll = target === undefined || employees.has(target) || ignored.has(target);
      for (const clientId of toAll ? [...pending.keys()] : [target]) {
        const asked = pending.get(clientId)?.ts;
        if (asked === undefined) continue;
        pending.delete(clientId);
        answers.push({
          chatId, clientId, employeeId: m.userId, asked, answered: m.ts,
          seconds: responseSeconds(shift, zone, asked, m.ts),
        });
      }
    }
    for (const [clientId, m] of pending) waiting.push({ chatId, messageId: m.id, clientId, asked: m.ts });
  }
  waiting.sort((a, b) => a.asked - b.asked);
  return { answers, waiting };
}

export function summarize(answers: Answer[]): Stats {
  const values = answers.flatMap((a) => (a.seconds === null ? [] : [a.seconds])).sort((a, b) => a - b);
  const n = values.length;
  const mid = n >> 1;
  return {
    count: n,
    offShift: answers.length - n,
    avg: n ? values.reduce((a, b) => a + b, 0) / n : null,
    median: n ? (n % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2) : null,
    min: n ? values[0] : null,
    max: n ? values[n - 1] : null,
  };
}

const ACK_WORDS = new Set(
  (
    'ок окей окк спасибо спасибки спс большое огромное благодарю благодарим понял поняла поняли ' +
    'понятно ясно принял приняла приняли принято хорошо хор отлично супер класс вам тебе ребята ' +
    'ага ok okay thanks thank you thx great got it'
  ).split(' '),
);

/** false для «спасибо», «ок», эмодзи и стикеров: ответа на них не ждут. */
export function needsReply(text: string | null | undefined, isSticker = false): boolean {
  if (isSticker) return false;
  if (!text) return true; // фото, файл, голосовое без подписи
  if (text.includes('?')) return true;
  return !(text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).every((word) => ACK_WORDS.has(word));
}
