import { strToU8 } from 'fflate';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Update } from 'grammy/types';
import request from 'supertest';
import { createApp } from './app.js';
import { AuthService } from './auth/auth.service.js';
import { BotService } from './bot/bot.service.js';
import { RemindersService } from './bot/reminders.service.js';
import { Config } from './config.js';
import { Database, NO_SHIFT } from './database.js';

const [ADMIN, SUP, CLIENT] = [1000, 100, 1];
const GROUP = { id: -1001234567890, type: 'supergroup', title: 'Чат <1>' };
const now = () => Math.floor(Date.now() / 1000);

let app: NestExpressApplication;
let config: Config;
let db: Database;
let auth: AuthService;
let calls: { method: string; text: string; [key: string]: any }[];
let updateId: number;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  config = new Config();
  config.adminIds = new Set([ADMIN]);
  app = await createApp(config, { logger: false });
  await app.init();
  db = app.get(Database);
  auth = app.get(AuthService);
  calls = [];
  updateId = 0;
  const { bot } = app.get(BotService);
  bot.botInfo = { id: 1, is_bot: true, first_name: 'bot', username: 'sla_bot' } as any;
  bot.api.config.use((_prev, method, payload) => {
    calls.push({ method, text: '', ...(payload as object) });
    return Promise.resolve({ ok: true, result: { file_path: 'x.json' } }) as any;
  });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await app.close();
});

const http = () => request(app.getHttpServer());
async function feed(update: object) {
  calls = [];
  await app.get(BotService).bot.handleUpdate({ update_id: ++updateId, ...update } as Update);
  return calls;
}
function say(uid: number, body: object, chat: object = { id: uid, type: 'private', first_name: 'A' }, date = now()) {
  const text = (body as { text?: string }).text;
  const entities = text?.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
  return feed({
    message: { message_id: updateId + 10, date, chat, from: { id: uid, is_bot: false, first_name: `U<${uid}>` }, entities, ...body },
  });
}
async function login() {
  const res = await http().post('/api/auth/login').send({ code: auth.issueCode(ADMIN) }).expect(200);
  return { token: res.body.accessToken as string, cookie: res.get('Set-Cookie')![0] };
}
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const ALWAYS = { start: '00:00', end: '00:00', days: DAYS };

describe('вход', () => {
  it('без токена закрыто всё, кроме входа', async () => {
    const paths = ['overview', 'waiting', 'employees', 'employees/1', 'candidates', 'clients', 'clients/1', 'chats'];
    for (const path of paths) await http().get(`/api/${path}`).expect(401);
    await http().post('/api/import').expect(401);
    await http().post('/api/employees').send({ id: 1, shift: ALWAYS }).expect(401);
    await http().get('/api/auth/info').expect(200, { bot: 'sla_bot' });
  });

  it('бот выдаёт админу одноразовый код', async () => {
    const [reply] = await say(ADMIN, { text: '/login' });
    const code = /<code>(.+?)<\/code>/.exec(reply.text)![1];
    const res = await http().post('/api/auth/login').send({ code: ` ${code.toLowerCase()} ` }).expect(200);
    expect(res.body.user).toEqual({ id: ADMIN, name: `U<${ADMIN}>` });
    expect(res.get('Set-Cookie')![0]).toMatch(/HttpOnly.*SameSite=Strict/);
    await http().post('/api/auth/login').send({ code }).expect(401);
    expect(await say(CLIENT, { text: '/login' })).toEqual([]);
  });

  it('админ по нику: права закрепляются за аккаунтом, а не за ником', async () => {
    const start = (id: number, username?: string) =>
      say(id, { text: '/login', from: { id, is_bot: false, first_name: 'A', username } });
    expect(await start(50, 'Boss_One')).toEqual([]);
    config.adminUsernames = new Set(['boss_one', 'boss_two']);
    expect(await start(51, 'boss_on')).toEqual([]);
    expect(await start(52)).toEqual([]);
    const [reply] = await start(50, 'Boss_One');
    const code = /<code>(.+?)<\/code>/.exec(reply.text)![1];
    const { body } = await http().post('/api/auth/login').send({ code }).expect(200);
    const open = () => http().get('/api/chats').set('Authorization', `Bearer ${body.accessToken}`);
    await open().expect(200);

    expect(await start(53, 'boss_one')).toEqual([]); // ник занял другой человек
    expect(await start(50, 'new_name')).toHaveLength(1); // прежний владелец сменил ник
    await say(54, { text: 'привет?', from: { id: 54, is_bot: false, first_name: 'B', username: 'Boss_Two' } }, GROUP);
    expect((await http().get('/api/waiting').set('Authorization', `Bearer ${body.accessToken}`)).body.items).toEqual([]);
    expect(await start(54, 'Boss_Two')).toHaveLength(1);

    config.adminUsernames.delete('boss_one');
    await open().expect(401);
    expect(await start(50, 'new_name')).toEqual([]);
  });

  it('код живёт 5 минут, новый отменяет прежний', async () => {
    const old = auth.issueCode(ADMIN);
    const fresh = auth.issueCode(ADMIN);
    await http().post('/api/auth/login').send({ code: old }).expect(401);
    vi.advanceTimersByTime(5 * 60_000);
    await http().post('/api/auth/login').send({ code: fresh }).expect(401);
    await http().post('/api/auth/login').send({}).expect(400);
  });

  it('access живёт 30 минут, сессия неделю от входа', async () => {
    let { token, cookie } = await login();
    const open = (t: string) => http().get('/api/chats').set('Authorization', `Bearer ${t}`);
    vi.advanceTimersByTime(29 * 60_000);
    await open(token).expect(200);
    vi.advanceTimersByTime(2 * 60_000);
    await open(token).expect(401);

    for (let day = 0; day < 6; day++) {
      vi.advanceTimersByTime(86400_000);
      const res = await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
      token = res.body.accessToken;
      cookie = res.get('Set-Cookie')![0];
      await open(token).expect(200);
    }
    vi.advanceTimersByTime(86400_000);
    await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('повтор старого refresh-токена закрывает сессию, но две вкладки сразу работают', async () => {
    const { cookie } = await login();
    const next = (await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200)).get('Set-Cookie')![0];
    const second = await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
    expect(second.get('Set-Cookie')).toBeUndefined();
    vi.advanceTimersByTime(61_000);
    await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    await http().post('/api/auth/refresh').set('Cookie', next).expect(401);
  });

  it('выход и снятие прав админа действуют сразу, refresh не подходит как access', async () => {
    const { token, cookie } = await login();
    const refresh = /refresh=([^;]+)/.exec(cookie)![1];
    await http().get('/api/chats').set('Authorization', `Bearer ${refresh}`).expect(401);
    await http().post('/api/auth/logout').set('Cookie', cookie).expect(204);
    await http().get('/api/chats').set('Authorization', `Bearer ${token}`).expect(401);

    const other = await login();
    config.adminIds.clear();
    await http().get('/api/chats').set('Authorization', `Bearer ${other.token}`).expect(401);
    await http().post('/api/auth/refresh').set('Cookie', other.cookie).expect(401);
  });
});

it('неизвестные адреса API и чужие методы дают 404, а не страницу дашборда', async () => {
  config.webDir = '/нет такой папки';
  await http().get('/api/nope').set('Authorization', `Bearer ${(await login()).token}`).expect(404);
  await http().post('/employees').expect(404);
});

describe('дашборд', () => {
  let agent: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    vi.setSystemTime(new Date('2025-12-03T07:00:00Z')); // среда, 12:00 в Алматы
    agent = request.agent(app.getHttpServer()).set('Authorization', `Bearer ${(await login()).token}`);
  });

  it('сотрудник: добавить, изменить, в архив, удалить; статистика пересчитывается', async () => {
    await say(CLIENT, { text: 'Где деньги?' }, GROUP, now() - 60);
    await say(SUP, { text: 'Смотрю' }, GROUP, now() - 30);
    expect((await agent.get('/api/candidates')).body.map((u: any) => u.id)).toEqual([CLIENT, SUP]);
    expect((await agent.get('/api/overview')).body.hasEmployees).toBe(false);

    await agent.post('/api/employees').send({ id: SUP, shift: ALWAYS }).expect(201);
    await agent.post('/api/employees').send({ id: SUP, shift: ALWAYS }).expect(409);
    const overview = (await agent.get('/api/overview?period=d').expect(200)).body;
    expect(overview.stats).toEqual({ count: 1, offShift: 0, avg: 30, median: 30, min: 30, max: 30 });
    expect(overview.hours).toHaveLength(24);
    expect(overview.hours[11]).toEqual({ hour: 11, count: 1, offShift: 0, avg: 30, median: 30, min: 30, max: 30 });
    expect(overview.series.at(-2)).toEqual({ at: '2025-12-03T11:00', avg: 30, count: 1 });
    expect(overview.series).toHaveLength(13);
    expect(overview.duty).toMatchObject({ now: true, people: [{ id: SUP }] });
    expect((await agent.get('/api/overview?period=w')).body.series).toHaveLength(7);
    expect((await agent.get(`/api/clients/${CLIENT}?period=a`)).body).toMatchObject({ stats: { avg: 30 }, rows: [{ id: SUP, min: 30 }] });
    const details = (await agent.get(`/api/employees/${SUP}`)).body;
    expect(details.rows[0]).toMatchObject({ id: CLIENT, avg: 30 });
    expect(details.hours.filter((h: any) => h.count).map((h: any) => h.hour)).toEqual([11]);

    await agent.patch(`/api/employees/${SUP}`).send({ shift: { start: '18:00', end: '02:30', days: [4, 2] } }).expect(204);
    let [employee] = (await agent.get('/api/employees')).body;
    expect(employee).toMatchObject({ shift: { start: 1080, end: 150, days: [2, 4] }, onShift: false, stats: { count: 0, offShift: 1 } });
    await agent.patch(`/api/employees/${SUP}`).send({ active: false }).expect(204);
    [employee] = (await agent.get('/api/employees')).body;
    expect(employee.active).toBe(false);
    await agent.delete(`/api/employees/${SUP}`).expect(204);
    await agent.delete(`/api/employees/${SUP}`).expect(404);
    await agent.get(`/api/employees/${SUP}`).expect(404);
  });

  it.each([
    { id: SUP }, { id: 'x', shift: ALWAYS }, { id: SUP, shift: { ...ALWAYS, days: [] } },
    { id: SUP, shift: { ...ALWAYS, days: [7] } }, { id: SUP, shift: { ...ALWAYS, days: [1, 1] } },
    { id: SUP, shift: { ...ALWAYS, start: '24:00' } }, { id: SUP, shift: 'x' },
  ])('отклоняет сотрудника %j', async (body) => {
    await agent.post('/api/employees').send(body).expect(400);
    expect(db.employees().size).toBe(0);
  });

  it('добавленный по нику узнаётся по первому сообщению, история пересчитывается', async () => {
    const add = (body: object) => agent.post('/api/employees').send(body);
    await add({ username: 'Kam_One', role: 'kam', shift: null }).expect(201, { id: -1 });
    await add({ username: 'sup_one', shift: ALWAYS }).expect(201, { id: -2 });
    await add({ username: 'SUP_ONE', shift: ALWAYS }).expect(409);
    await add({ username: 'a b', shift: ALWAYS }).expect(400);
    await agent.patch('/api/employees/-2').send({ role: 'boss' }).expect(400);
    await agent.patch('/api/employees/-2').send({ role: 'line2' }).expect(204);
    expect((await agent.get('/api/candidates')).body).toEqual([]);

    await say(CLIENT, { text: 'Где деньги?' }, GROUP, now() - 60);
    await say(SUP, { text: 'Смотрю' }, GROUP, now() - 30); // ника ещё нет: считается клиентом
    expect((await agent.get('/api/waiting')).body.items).toHaveLength(2);
    const from = { id: SUP, is_bot: false, first_name: 'Саппорт', username: 'Sup_One' };
    await say(SUP, { text: 'ок', from }, GROUP);
    expect((await agent.get('/api/waiting')).body.items).toEqual([]);
    const list = (await agent.get('/api/employees?period=d')).body;
    expect(list.map((e: any) => [e.id, e.role, e.shift.days.length, e.stats.avg])).toEqual([[-1, 'kam', 0, null], [SUP, 'line2', 7, 30]]);
    expect(db.users().has(-2)).toBe(false);

    await agent.delete('/api/employees/-1').expect(204);
    expect(db.users().has(-1)).toBe(false);
  });

  it('без смены: ответ закрывает вопрос, но не входит в среднее', async () => {
    db.setEmployee(SUP, NO_SHIFT);
    await say(CLIENT, { text: '?' }, GROUP, now() - 60);
    await say(SUP, { text: 'да' }, GROUP, now() - 30);
    const { stats, waiting, duty } = (await agent.get('/api/overview')).body;
    expect([stats.count, stats.offShift, waiting, duty]).toEqual([0, 1, 0, { now: false, start: null, people: [] }]);
    await agent.patch(`/api/employees/${SUP}`).send({ shift: ALWAYS }).expect(204);
    expect((await agent.get('/api/overview')).body.stats.avg).toBe(30);
    await agent.patch(`/api/employees/${SUP}`).send({ shift: null }).expect(204);
    expect(db.employees().get(SUP)?.shift.days).toEqual([]);
  });

  it('ждут ответа: ссылка на сообщение и время только в смену', async () => {
    db.setEmployee(SUP, { start: 11 * 60 + 50, end: 18 * 60, days: DAYS });
    await say(CLIENT, { text: 'Алло?' }, GROUP, now() - 3600);
    const { body } = await agent.get('/api/waiting').expect(200);
    expect(body).toMatchObject({ onShift: true, items: [{ clientId: CLIENT, chat: 'Чат <1>', seconds: 600 }] });
    expect(body.items[0].link).toBe('https://t.me/c/1234567890/10');
    expect((await say(ADMIN, { text: '/wait' }))[0].text).toContain('U&lt;1&gt;</a> (Чат &lt;1&gt;): 10 мин');
  });

  it('клиента можно скрыть и вернуть', async () => {
    db.setEmployee(SUP, { start: 0, end: 0, days: DAYS });
    await say(CLIENT, { text: '?' }, GROUP, now() - 60);
    await say(SUP, { text: 'да' }, GROUP, now() - 30);
    await agent.patch(`/api/clients/${CLIENT}`).send({ ignored: true }).expect(204);
    expect((await agent.get('/api/clients')).body).toEqual({ items: [], hidden: [{ id: CLIENT, name: 'U<1>' }] });
    await agent.patch(`/api/clients/${CLIENT}`).send({ ignored: false }).expect(204);
    expect((await agent.get('/api/clients')).body.items).toHaveLength(1);
    await agent.patch('/api/clients/555').send({ ignored: true }).expect(404);
    await agent.get('/api/clients?period=x').expect(400);
  });

  it('импорт файлом', async () => {
    const data = { type: 'private_group', id: 5, name: 'Архив', messages: [
      { id: 1, type: 'message', date_unixtime: '1764500000', from: 'Аня', from_id: 'user1', text: 'Где?' }] };
    const send = (body: unknown) => agent.post('/api/import').attach('file', Buffer.from(strToU8(JSON.stringify(body))), 'result.json');
    expect((await send(data).expect(200)).body).toEqual({ title: 'Архив', total: 1, added: 1 });
    expect((await send(data)).body.added).toBe(0);
    expect((await send([]).expect(400)).body.message).toContain('не экспорт');
    await agent.post('/api/import').expect(400);
    expect((await agent.get('/api/chats')).body).toEqual([{ id: -5, title: 'Архив', messages: 1, first: 1764500000, last: 1764500000, status: 'unknown', statusAt: null, proved: false }]);
  });
});

describe('бот', () => {
  it('добавляет сотрудника: выбор, ошибка в смене, сохранение', async () => {
    expect((await say(ADMIN, { text: '/add' }))[0].reply_markup.keyboard[0][0].request_users).toBeDefined();
    await say(ADMIN, { users_shared: { request_id: 1, users: [{ user_id: SUP, first_name: 'Саппорт' }] } });
    expect((await say(ADMIN, { text: 'утром' }))[0].text).toContain('Не понял');
    expect((await say(ADMIN, { text: '22-6 пн-пт' }))[0].text).toContain('22:00–06:00, пн-пт');
    expect(db.employees().get(SUP)?.shift).toEqual({ start: 1320, end: 360, days: [0, 1, 2, 3, 4] });
    expect((await say(ADMIN, { text: '/stats' }))[0].text).toContain('Среднее время ответа');
  });

  it('добавляет по нику, пересылке и ID', async () => {
    await say(ADMIN, { text: '/add' });
    expect((await say(ADMIN, { text: '@плохой ник' }))[0].text).toContain('Не удалось');
    expect((await say(ADMIN, { text: '@New_Sup' }))[0].text).toContain('время смены');
    expect((await say(ADMIN, { text: '9-18' }))[0].text).toContain('Узнаю @New_Sup по нику');
    await say(ADMIN, { text: '/add' });
    db.upsertUser(SUP, 'Саппорт', 'some_sup');
    expect((await say(ADMIN, { text: '@Some_Sup' }))[0].text).toContain('время смены');
    await say(ADMIN, { text: '/add' });
    const origin = { type: 'user', date: 1, sender_user: { id: 7, is_bot: false, first_name: 'Пётр' } };
    expect((await say(ADMIN, { text: 'x', forward_origin: origin }))[0].text).toContain('время смены');
    await say(ADMIN, { text: '/add' });
    expect((await say(ADMIN, { text: '777' }))[0].text).toContain('время смены');
    expect(db.users().get(7)?.name).toBe('Пётр');
  });

  it('чужим отвечает только на /id', async () => {
    for (const text of ['/start', '/add', '/stats', '/wait', 'привет']) expect(await say(CLIENT, { text })).toEqual([]);
    expect((await say(CLIENT, { text: '/id' }))[0].text).toContain(String(CLIENT));
  });

  describe('напоминание перед сменой', () => {
    const start = (from: object = {}) =>
      say(SUP, { text: '/start', from: { id: SUP, is_bot: false, first_name: 'Саппорт', username: 'Sup_One', ...from } });
    const at = (time: string) => vi.setSystemTime(new Date(`2025-12-03T${time}+05:00`)); // среда
    const check = async () => {
      calls = [];
      await app.get(RemindersService).check();
      return calls.filter((c) => c.method === 'sendMessage');
    };
    const answer = (reply: (method: string) => object | undefined) =>
      app.get(BotService).bot.api.config.use((prev, method, payload) => {
        const result = reply(method);
        return result ? (Promise.resolve(result) as any) : prev(method, payload);
      });

    beforeEach(async () => {
      at('01:40:00');
      await say(CLIENT, { text: 'Где деньги?' }, GROUP);
      db.addByUsername('sup_one', { start: 540, end: 1080, days: [2] });
    });

    it('Start узнаёт сотрудника по нику, напоминание приходит один раз за 15 минут', async () => {
      answer((method) => (method === 'getChatMember' ? { ok: true, result: { status: 'member' } } : undefined));
      at('08:50:00');
      expect(await check()).toEqual([]); // ещё не нажал Start
      expect((await start())[0].text).toContain('09:00–18:00');
      expect(db.employees().get(SUP)).toMatchObject({ reachable: true });
      at('08:44:59');
      expect(await check()).toEqual([]);
      at('08:45:00');
      const [message] = await check();
      expect(message).toMatchObject({ chat_id: SUP, parse_mode: 'HTML' });
      expect(message.text).toContain('Смена в 09:00, через 15 мин');
      expect(message.text).toMatch(/Ждут ответа: 1\n• <a href="https:\/\/t\.me\/c\/1234567890\/\d+">Чат &lt;1&gt;<\/a>: U&lt;1&gt; ждёт 7 ч 5 мин/);
      at('08:46:00');
      expect(await check()).toEqual([]);
      vi.setSystemTime(new Date('2025-12-04T08:50:00+05:00')); // четверг, смены нет
      expect(await check()).toEqual([]);
    });

    it('чужие чаты не показывает', async () => {
      answer((method) => (method === 'getChatMember' ? { ok: true, result: { status: 'left' } } : undefined));
      await start();
      at('08:50:00');
      const [{ text }] = await check();
      expect(text).toContain('никто не ждёт');
      expect(text).not.toContain('Чат');
    });

    it('сбой повторяется, остановленный бот больше не пишет', async () => {
      let code = 500;
      answer((method) => (method === 'getChatMember' ? { ok: false, error_code: 400, description: 'x' }
        : method === 'sendMessage' && code ? { ok: false, error_code: code, description: 'x' } : undefined));
      code = 0;
      await start();
      at('08:50:00');
      code = 500;
      await check();
      expect(db.employees().get(SUP)).toMatchObject({ reachable: true, reminded: 0 });
      code = 403;
      await check();
      expect(db.employees().get(SUP)?.reachable).toBe(false);
      code = 0;
      expect(await check()).toEqual([]);
      await start();
      expect(await check()).toHaveLength(1);
    });
  });

  it('импортирует присланный файл', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>')));
    const replies = await say(ADMIN, { document: { file_id: 'f', file_unique_id: 'f', file_size: 10 } });
    expect(replies.at(-1)!.text).toContain('Это не JSON');
    const big = await say(ADMIN, { document: { file_id: 'f', file_unique_id: 'f', file_size: 21 * 1024 * 1024 } });
    expect(big.map((c) => c.method)).toEqual(['sendMessage']);
  });

  it.each([[ADMIN, 'sendMessage'], [CLIENT, 'leaveChat']])('добавлен в чат пользователем %i: %s', async (id, method) => {
    const me = { id: 1, is_bot: true, first_name: 'bot' };
    const done = await feed({ my_chat_member: {
      chat: GROUP, date: 1, from: { id, is_bot: false, first_name: 'A' },
      old_chat_member: { status: 'left', user: me }, new_chat_member: { status: 'member', user: me } } });
    expect(done.map((c) => c.method).filter((m) => m !== 'getMe')).toEqual([method]);
    expect(db.chats()).toHaveLength(id === ADMIN ? 1 : 0);
  });

  describe('доступ к чату', () => {
    const me = { id: 1, is_bot: true, first_name: 'bot' };
    let privacy: boolean;
    let member: object;
    const sent = () => calls.filter((c) => c.method === 'sendMessage');
    const change = async (from: string, to: string, by = ADMIN) => {
      await feed({ my_chat_member: { chat: GROUP, date: 1, from: { id: by, is_bot: false, first_name: 'Кто <то>' },
        old_chat_member: { status: from, user: me }, new_chat_member: { status: to, user: me } } });
      return sent();
    };
    const check = async () => {
      calls = [];
      await app.get(BotService).chats.check();
      return sent();
    };
    const status = () => db.chatStatus(GROUP.id);

    beforeEach(() => {
      privacy = true;
      member = { ok: true, result: { status: 'member' } };
      app.get(BotService).bot.api.config.use((prev, method, payload) => {
        if (method === 'getMe') return Promise.resolve({ ok: true, result: { ...me, can_read_all_group_messages: !privacy } }) as any;
        return method === 'getChatMember' ? (Promise.resolve(member) as any) : prev(method, payload);
      });
    });

    it('без доступа к сообщениям предупреждает, права админа чата исправляют', async () => {
      config.adminIds.add(1001);
      const [first, second] = await change('left', 'member');
      expect(first).toMatchObject({ chat_id: ADMIN, parse_mode: 'HTML' });
      expect(first.text).toMatch(/«Чат &lt;1&gt;», но не видит сообщения[^]*\/setprivacy[^]*Импорт прошлых сообщений/);
      expect(second.chat_id).toBe(1001);
      expect(second.text).not.toContain('Импорт прошлых');
      expect(status()).toBe('blind');
      expect(await check()).toEqual([]);
      // Настройку выключили, но без повторного добавления она не действует.
      privacy = false;
      expect(await check()).toEqual([]);
      expect(status()).toBe('blind');
      expect((await change('member', 'administrator'))[0].text).toContain('Бот читает чат');
      expect(status()).toBe('ok');
    });

    it('удаление: сообщает кто и что делать, повторно не пишет, возвращение видно', async () => {
      privacy = false;
      expect((await change('left', 'member'))[0].text).toContain('Бот читает чат');
      const [lost] = await change('member', 'kicked', CLIENT);
      expect(lost.text).toMatch(/Бота больше нет в чате[^]*Кто: Кто &lt;то&gt;[^]*Если удалили по ошибке/);
      member = { ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' };
      expect(await check()).toEqual([]);
      expect(status()).toBe('lost');
      expect((await change('kicked', 'member'))[0].text).toContain('Бот читает чат');
      member = { ok: false, error_code: 500, description: 'Internal' };
      expect(await check()).toEqual([]);
      expect(status()).toBe('ok');
      member = { ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' };
      expect((await check())[0].text).toContain('Бота больше нет');
    });

    it('пришедшее сообщение доказывает доступ, команда боту нет', async () => {
      await change('left', 'member');
      await say(CLIENT, { text: '/id' }, GROUP);
      expect(status()).toBe('blind');
      await say(CLIENT, { text: 'привет' }, GROUP);
      expect(sent()[0].text).toContain('Бот читает чат');
      expect(await check()).toEqual([]);
      expect(status()).toBe('ok');
    });

    it('чат из импорта, где бота не было, никого не тревожит', async () => {
      db.upsertChat(-5, 'Архив');
      member = { ok: false, error_code: 400, description: 'Bad Request: chat not found' };
      expect(await check()).toEqual([]);
      expect(db.chatStatus(-5)).toBe('absent');
    });
  });

  it('служебные события, боты и анонимные админы не сохраняются', async () => {
    await say(CLIENT, { new_chat_title: 'x' }, GROUP);
    await say(CLIENT, { pinned_message: { message_id: 1, date: 1, chat: GROUP } }, GROUP);
    await say(CLIENT, { sender_chat: GROUP, text: 'анонимно' }, GROUP);
    await say(CLIENT, { from: { id: 9, is_bot: true, first_name: 'b' }, text: 'бот' }, GROUP);
    expect(db.messages()).toEqual([]);
    await say(CLIENT, { photo: [], caption: 'спасибо' }, GROUP);
    expect(db.messages()).toMatchObject([{ needsReply: false }]);
  });
});
