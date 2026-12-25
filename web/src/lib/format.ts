import type { Role, Shift } from './api'

export const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
export const DAY_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']

export function duration(seconds: number | null): string {
  if (seconds === null) return '—'
  const s = Math.round(seconds)
  if (s < 60) return `${s} сек`
  if (s < 3600) return `${Math.floor(s / 60)} мин${s < 600 && s % 60 ? ` ${s % 60} сек` : ''}`
  if (s < 86400) return `${Math.floor(s / 3600)} ч${s % 3600 >= 60 ? ` ${Math.floor((s % 3600) / 60)} мин` : ''}`
  return `${Math.floor(s / 86400)} д${s % 86400 >= 3600 ? ` ${Math.floor((s % 86400) / 3600)} ч` : ''}`
}

/** plural(5, 'ответ', 'ответа', 'ответов') → «5 ответов» */
export function plural(n: number, one: string, few: string, many: string): string {
  const form = new Intl.PluralRules('ru').select(n)
  return `${n.toLocaleString('ru')} ${form === 'one' ? one : form === 'few' ? few : many}`
}

export const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

export function shiftDays({ days }: Shift): string {
  if (days.length === 7) return 'ежедневно'
  const range = days.length > 2 && days[days.length - 1] - days[0] === days.length - 1
  return range ? `${DAYS[days[0]]}–${DAYS[days[days.length - 1]]}` : days.map((d) => DAYS[d]).join(', ')
}

export const shiftHours = ({ start, end }: Shift) =>
  start === end ? (start ? `сутки с ${clock(start)}` : 'круглосуточно') : `${clock(start)}–${clock(end)}`

export const shiftLabel = (shift: Shift) => (shift.days.length ? `${shiftHours(shift)}, ${shiftDays(shift)}` : 'без смены')

export const ROLES: Record<Role, string> = { support: 'Суппорт', kam: 'КАМ', line2: '2-я линия' }

export const dateTime = (ts: number, timeZone: string) =>
  new Date(ts * 1000).toLocaleString('ru', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const date = (ts: number, timeZone: string) =>
  new Date(ts * 1000).toLocaleDateString('ru', { timeZone, day: 'numeric', month: 'short', year: 'numeric' })

export const initials = (name: string) =>
  name.split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase() || '?'

/** Подпись точки графика: «14:00», «3 дек.», «дек. 2025 г.» */
export function pointLabel(at: string, full = false): string {
  if (at.length > 10) return at.slice(11)
  const month = full ? 'long' : 'short'
  const day = new Date(`${at.length === 7 ? `${at}-01` : at}T00:00:00Z`)
  return day.toLocaleDateString('ru', at.length === 7
    ? { timeZone: 'UTC', month, year: 'numeric' }
    : { timeZone: 'UTC', day: 'numeric', month, ...(full && { weekday: 'short' }) })
}
