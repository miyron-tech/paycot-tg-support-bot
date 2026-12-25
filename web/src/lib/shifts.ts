/** Геометрия смен для графика. Минуты от полуночи, дни недели с понедельника. */
import type { Shift, ShiftInput } from './api'
import { clock } from './format'

export const DAY = 1440
/** Шаг перетаскивания. */
export const STEP = 15

const mod = (n: number, m: number) => ((n % m) + m) % m
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** Одинаковые начало и конец: смена на сутки. */
const length = ({ start, end }: Shift) => mod(end - start, DAY) || DAY

export type Mode = 'move' | 'start' | 'end'

/** Сдвигает смену или один её край. Начало, ушедшее за полночь, переносит смену на соседний день недели. */
export function drag(shift: Shift, mode: Mode, by: number): Shift {
  let { start } = shift
  let size = length(shift)
  if (mode === 'move') start += by
  if (mode === 'end') size = clamp(size + by, STEP, DAY)
  if (mode === 'start') {
    const moved = clamp(by, size - DAY, size - STEP)
    start += moved
    size -= moved
  }
  const days = Math.floor(start / DAY)
  return {
    start: mod(start, DAY),
    end: mod(start + size, DAY),
    days: shift.days.map((d) => mod(d + days, 7)).sort((a, b) => a - b),
  }
}

export interface Piece { from: number; to: number; hasStart: boolean; hasEnd: boolean }

/** Видимые в этот день части смены: хвост вчерашней ночной и сегодняшняя. */
export function pieces(shift: Shift, day: number): Piece[] {
  const out: Piece[] = []
  const end = shift.start + length(shift)
  if (end > DAY && shift.days.includes(mod(day - 1, 7))) out.push({ from: 0, to: end - DAY, hasStart: false, hasEnd: true })
  if (shift.days.includes(day)) out.push({ from: shift.start, to: Math.min(end, DAY), hasStart: true, hasEnd: end <= DAY })
  return out
}

export interface Segment<T> { from: number; to: number; people: T[] }

/** Делит сутки на отрезки, внутри которых на смене одни и те же люди. */
export function coverage<T extends { shift: Shift }>(people: T[], day: number): Segment<T>[] {
  const all = people.map((person) => ({ person, list: pieces(person.shift, day) }))
  const edges = [...new Set([0, DAY, ...all.flatMap((a) => a.list.flatMap((p) => [p.from, p.to]))])].sort((a, b) => a - b)
  return edges.slice(1).map((to, i) => {
    const from = edges[i]
    return { from, to, people: all.filter((a) => a.list.some((p) => p.from <= from && p.to >= to)).map((a) => a.person) }
  })
}

export const sameShift = (a: Shift, b: Shift) =>
  a.days.join() === b.days.join() && (!a.days.length || (a.start === b.start && a.end === b.end))

export const toInput = ({ start, end, days }: Shift): ShiftInput =>
  days.length ? { start: clock(start), end: clock(end), days } : null

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
export const fromInput = (input: ShiftInput): Shift =>
  input ? { start: minutes(input.start), end: minutes(input.end), days: input.days } : { start: 0, end: 0, days: [] }
