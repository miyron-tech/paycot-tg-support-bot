/** Запросы к API. Access-токен живёт только в памяти, refresh лежит в httpOnly-cookie. */
export interface Session {
  accessToken: string
  user: { id: number; name: string }
  timezone: string
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let token: string | null = null
let refreshing: Promise<Session> | null = null
let onExpired = () => {}

export const setExpiredHandler = (handler: () => void) => {
  onExpired = handler
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData
  let response: Response
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && !form && { 'Content-Type': 'application/json' }),
      },
      body: form ? body : body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.')
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (response.ok) return data as T
  const message = Array.isArray(data?.message) ? data.message.join('. ') : data?.message
  throw new ApiError(response.status, response.status < 500 && message ? message : 'Ошибка сервера. Попробуйте ещё раз.')
}

/** Один обмен refresh-токена на все одновременные запросы. */
export function refresh(): Promise<Session> {
  refreshing ??= send<Session>('POST', 'auth/refresh')
    .then((session) => {
      token = session.accessToken
      return session
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(method, path, body)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
  }
  try {
    await refresh()
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) onExpired()
    throw error
  }
  return send<T>(method, path, body)
}

export async function login(code: string): Promise<Session> {
  const session = await send<Session>('POST', 'auth/login', { code })
  token = session.accessToken
  return session
}

export async function logout(): Promise<void> {
  await send('POST', 'auth/logout')
  token = null
}

export const botInfo = () => send<{ bot: string | null }>('GET', 'auth/info')

// --- данные ---
export type Period = 'd' | 'w' | 'm' | 'a'

export interface Stats {
  count: number
  offShift: number
  avg: number | null
  median: number | null
  min: number | null
  max: number | null
}
export interface Row extends Stats { id: number; name: string }
export interface Point { at: string; avg: number | null; count: number }
/** Час суток, в который клиент написал. */
export interface Hour extends Stats { hour: number }
export interface Shift { start: number; end: number; days: number[] }
/** null: без смены */
export type ShiftInput = { start: string; end: string; days: number[] } | null
export interface Person { id: number; name: string; username: string | null }
export type Role = 'support' | 'kam' | 'line2'
/** id < 0: добавлен по нику и ещё не писал в чаты. */
export interface Employee extends Person { role: Role; reachable: boolean; shift: Shift; active: boolean; onShift: boolean; stats: Stats }
export interface Details { stats: Stats; series: Point[]; hours: Hour[]; rows: Row[] }
export interface Overview {
  stats: Stats
  previous: Stats | null
  series: Point[]
  hours: Hour[]
  employees: Row[]
  slowest: Row[]
  waiting: number
  duty: { now: boolean; start: number | null; people: { id: number; name: string }[] }
  hasEmployees: boolean
}
export interface Waiting {
  onShift: boolean
  items: { clientId: number; client: string; chat: string; asked: number; seconds: number; link: string | null }[]
}
export interface Clients { items: Row[]; hidden: { id: number; name: string }[] }
/** ok: читает; blind: в чате, но не видит сообщения; lost: удалён; absent: только импорт; unknown: ещё не проверен */
export type ChatStatus = 'ok' | 'blind' | 'lost' | 'absent' | 'unknown'
export interface Chat {
  id: number
  title: string
  messages: number
  first: number | null
  last: number | null
  status: ChatStatus
  statusAt: number | null
}
