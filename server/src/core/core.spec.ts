import { strToU8, zipSync } from 'fflate';
import { Config } from '../config.js';
import { Database } from '../database.js';
import { ImportFailed, parseExport } from './export.js';
import {
  type Msg, type Shift, analyze, coveredSeconds, needsReply, onDuty, parseShift, shiftText, summarize, workSeconds,
} from './metrics.js';
import { Zone } from './time.js';

const TZ = new Zone('Asia/Almaty');
const DAY = parseShift('9-18');
const [A, B, SUP, SUP2] = [1, 2, 100, 101];
/** Декабрь 2025, первое число: понедельник. Алматы: UTC+5. */
const ts = (day: number, hour: number, minute = 0) => Date.UTC(2025, 11, day, hour - 5, minute) / 1000;

type Row = [user: number, ts: number, replyTo?: number | null, needs?: boolean];
const run = (rows: Row[], employees: [number, Shift][] = [[SUP, DAY]], ignored: number[] = []) =>
  analyze(
    rows.map(([userId, at, replyTo = null, needs = true], i): Msg => (
      { chatId: -1, id: i + 1, userId, ts: at, replyTo, needsReply: needs }
    )),
    new Map(employees), TZ, new Set(ignored),
  );

const chatExport = (change: object = {}) => ({
  name: 'Клиент', type: 'private_supergroup', id: 1234567890,
  messages: [
    { id: 1, type: 'service', date_unixtime: '1', actor_id: 'user1' },
    { id: 2, type: 'message', date_unixtime: String(ts(1, 10)), from: 'Аня', from_id: 'user1',
      text: ['Привет ', { type: 'bold', text: 'где?' }] },
    { id: 3, type: 'message', date_unixtime: String(ts(1, 10, 5)), from: null, from_id: 'user100',
      reply_to_message_id: 2, text: 'Смотрю' },
    { id: 4, type: 'message', date_unixtime: String(ts(1, 11)), from: 'Группа', from_id: 'channel1234567890', text: 'анонимно' },
  ],
  ...change,
});
const json = (value: unknown) => strToU8(JSON.stringify(value));

describe('смены', () => {
  it.each([
    ['09:00-18:00', 540, 1080, [0, 1, 2, 3, 4, 5, 6]],
    ['9-18 пн-пт', 540, 1080, [0, 1, 2, 3, 4]],
    ['22:00 – 06:30 пн, ср', 1320, 390, [0, 2]],
    ['9-18 сб-пн', 540, 1080, [0, 5, 6]],
    ['9:00-24:00', 540, 0, [0, 1, 2, 3, 4, 5, 6]],
  ])('разбирает «%s»', (text, start, end, days) => {
    expect(parseShift(text)).toEqual({ start, end, days });
  });

  it.each(['', 'утром', '25-30', '9-18 foo', '9:70-18', '18'])('отклоняет «%s»', (text) => {
    expect(() => parseShift(text)).toThrow();
  });

  it('текст смены разбирается обратно', () => {
    for (const t of ['9-18', '9-18 пн-пт', '22-6 пн,ср']) expect(parseShift(shiftText(parseShift(t)))).toEqual(parseShift(t));
  });

  it('считает только время внутри смены', () => {
    expect(workSeconds(DAY, TZ, ts(1, 3), ts(1, 9, 5))).toBe(300);
    expect(workSeconds(DAY, TZ, ts(1, 17, 50), ts(2, 9, 5))).toBe(900);
    const night = parseShift('22-6 пн');
    expect(workSeconds(night, TZ, ts(2, 1), ts(2, 1, 10))).toBe(600);
    expect(workSeconds(night, TZ, ts(3, 1), ts(3, 1, 10))).toBe(0);
    expect(workSeconds(parseShift('9-18 пн-пт'), TZ, ts(5, 17, 50), ts(8, 9, 5))).toBe(900);
    expect(workSeconds(parseShift('0-0'), TZ, ts(1, 0), ts(3, 0))).toBe(2 * 86400);
  });

  it('учитывает перевод часов', () => {
    const berlin = new Zone('Europe/Berlin');
    const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400_000;
    const utc = (...a: [number, number, number, number, number]) => Date.UTC(a[0], a[1] - 1, ...(a.slice(2) as [number])) / 1000;
    expect(berlin.at(day(2025, 3, 30), 150)).toBe(utc(2025, 3, 30, 1, 30)); // 02:30 не существует
    expect(berlin.at(day(2025, 10, 26), 150)).toBe(utc(2025, 10, 26, 0, 30)); // 02:30 бывает дважды, берём первое
    expect(berlin.at(day(2025, 10, 27), 0) - berlin.at(day(2025, 10, 26), 0)).toBe(25 * 3600);
  });
});

describe('ответы', () => {
  it('отсчёт идёт от первого сообщения', () => {
    const { answers, waiting } = run([[A, ts(1, 10)], [A, ts(1, 10, 3)], [SUP, ts(1, 10, 5)], [SUP, ts(1, 10, 9)]]);
    expect(answers.map((a) => a.seconds)).toEqual([300]);
    expect(waiting).toEqual([]);
  });

  it('reply закрывает одного клиента, обычное сообщение всех', () => {
    const one = run([[A, ts(1, 10)], [B, ts(1, 10, 1)], [SUP, ts(1, 10, 5), 1]]);
    expect(one.answers.map((a) => a.clientId)).toEqual([A]);
    expect(one.waiting.map((p) => [p.clientId, p.messageId])).toEqual([[B, 2]]);
    const all = run([[A, ts(1, 10)], [B, ts(1, 10, 1)], [SUP, ts(1, 10, 5)]]);
    expect(all.answers.map((a) => [a.clientId, a.seconds])).toEqual([[A, 300], [B, 240]]);
  });

  it('ответ вне смены не входит в среднее', () => {
    const { answers } = run([[A, ts(1, 20)], [SUP, ts(1, 20, 5)], [A, ts(2, 10)], [SUP, ts(2, 10, 2)]]);
    expect(summarize(answers)).toMatchObject({ count: 1, offShift: 1, avg: 120 });
  });

  it('мгновенный ответ считается нулём', () => {
    expect(summarize(run([[A, ts(1, 10)], [SUP, ts(1, 10)]]).answers)).toMatchObject({ count: 1, avg: 0 });
  });

  it('скрытые люди и «спасибо» не ждут ответа', () => {
    expect(run([[A, ts(1, 10)], [B, ts(1, 10), null, false]], undefined, [A])).toEqual({ answers: [], waiting: [] });
  });

  it('у каждого сотрудника своя смена', () => {
    const { answers } = run([[A, ts(1, 17)], [SUP2, ts(1, 18, 5)]], [[SUP, DAY], [SUP2, parseShift('18-0')]]);
    expect(answers[0]).toMatchObject({ employeeId: SUP2, seconds: 300 });
  });

  it('окна между сменами не считаются', () => {
    const team: [number, Shift][] = [[SUP, parseShift('8-12')], [SUP2, parseShift('16-20')]];
    expect(run([[A, ts(1, 13)], [SUP2, ts(1, 16, 5)]], team).answers[0].seconds).toBe(300);
    expect(run([[A, ts(1, 11, 50)], [SUP, ts(2, 8, 5)]], team).answers[0].seconds).toBe(900);
    expect(summarize(run([[A, ts(1, 13)], [SUP, ts(1, 13, 30)]], team).answers)).toMatchObject({ avg: null, offShift: 1 });

    expect(coveredSeconds(team.map(([, s]) => s), TZ, ts(1, 11), ts(1, 17))).toBe(2 * 3600);
    expect(coveredSeconds(['8-12', '10-14', '9-10'].map(parseShift), TZ, ts(1, 0), ts(2, 0))).toBe(6 * 3600);

    const map = new Map(team);
    expect(onDuty(map, TZ, ts(1, 9))).toEqual({ ids: [SUP], start: ts(1, 9) });
    expect(onDuty(map, TZ, ts(1, 13))).toEqual({ ids: [SUP2], start: ts(1, 16) });
    expect(onDuty(map, TZ, ts(1, 21))).toEqual({ ids: [SUP], start: ts(2, 8) });
    expect(onDuty(new Map([[SUP, parseShift('9-18 пн')]]), TZ, ts(1, 18))).toEqual({ ids: [SUP], start: ts(8, 9) });
    expect(onDuty(new Map(), TZ, ts(1, 9))).toEqual({ ids: [], start: null });
  });

  it('отличает вопрос от благодарности', () => {
    for (const t of ['Спасибо большое!', 'ок', '👍', '+', 'Понял, спасибо']) expect(needsReply(t)).toBe(false);
    for (const t of ['ок?', '??', 'спасибо, а когда вывод', null, '', 'да', '5000']) expect(needsReply(t)).toBe(true);
    expect(needsReply(null, true)).toBe(false);
  });
});

describe('импорт', () => {
  it('читает json и zip, повторный импорт не даёт дублей', () => {
    const data = parseExport(json(chatExport()));
    expect(data.chatId).toBe(-1001234567890);
    expect(data.messages.map((m) => m.id)).toEqual([2, 3]);
    expect(parseExport(zipSync({ 'ChatExport/result.json': json(chatExport()), 'x.txt': json('') }))).toEqual(data);

    const db = new Database(new Config());
    db.addMessages([data.messages[0]]);
    expect(db.saveExport(data)).toBe(1);
    expect(db.saveExport(data)).toBe(0);
    expect(analyze(db.messages(), new Map([[100, DAY]]), TZ).answers[0].seconds).toBe(300);
  });

  it.each([
    ['html', strToU8('<html>')], ['массив', json([])], ['пустой объект', json({})], ['битый zip', strToU8('PKxx')],
    ['личный чат', json(chatExport({ type: 'personal_chat' }))],
    ['сообщение без полей', json(chatExport({ messages: [{ type: 'message', from_id: 'user1' }] }))],
    ['два json', zipSync({ 'a.json': json({}), 'b.json': json({}) })],
  ])('отклоняет: %s', (_, data) => {
    expect(() => parseExport(data)).toThrow(ImportFailed);
  });
});

it('база: сотрудник, архив и превращение группы в супергруппу', () => {
  const db = new Database(new Config());
  const shift = parseShift('22-6 пн-пт');
  db.setEmployee(5, shift);
  db.setActive(5, false);
  expect([...db.employees()]).toEqual([[5, { shift, active: false, role: 'support', reachable: false, reminded: 0 }]]);
  db.upsertChat(-10, 'x');
  const msg = { chatId: -10, id: 2, userId: 1, ts: 100, replyTo: 1, needsReply: true };
  db.addMessages([msg]);
  db.migrateChat(-10, -1005);
  expect(db.chats()).toMatchObject([{ id: -1005, title: 'x', messages: 1, first: 100, last: 100 }]);
  expect(db.messages()).toEqual([{ ...msg, chatId: -1005, id: 2 - 1e9, replyTo: 1 - 1e9 }]);
});
