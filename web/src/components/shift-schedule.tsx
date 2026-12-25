import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Employee } from '@/lib/api'
import { useSession } from '@/lib/context'
import { DAYS, clock, shiftHours } from '@/lib/format'
import { cn } from '@/lib/utils'

const DAY = 1440
const HOURS = [0, 6, 12, 18, 24]
type Part = [from: number, to: number]

/** Части смен внутри дня недели, с хвостом ночной смены из предыдущего дня. */
function parts({ shift }: Employee, day: number): Part[] {
  const out: Part[] = []
  const overnight = shift.end <= shift.start
  if (overnight && shift.end > 0 && shift.days.includes((day + 6) % 7)) out.push([0, shift.end])
  if (shift.days.includes(day)) out.push([shift.start, overnight ? DAY : shift.end])
  return out
}

function gaps(all: Part[]): Part[] {
  const out: Part[] = []
  let reached = 0
  for (const [from, to] of all.sort((a, b) => a[0] - b[0])) {
    if (from > reached) out.push([reached, from])
    reached = Math.max(reached, to)
  }
  if (reached < DAY) out.push([reached, DAY])
  return out
}

function nowIn(timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date()).map((x) => [x.type, x.value]),
  )
  return { day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday), minute: Number(p.hour) * 60 + Number(p.minute) }
}

const percent = (minutes: number) => `${(minutes / DAY) * 100}%`
const color = (i: number) => (i < 8 ? `var(--chart-${i + 1})` : 'var(--muted-foreground)')

export function ShiftSchedule({ employees }: { employees: Employee[] }) {
  const { timezone } = useSession()
  // Порядок по ID: цвет человека не меняется, когда других переименовали или отправили в архив.
  const colors = new Map(employees.toSorted((a, b) => a.id - b.id).map((e, i) => [e.id, color(i)]))
  const active = employees.filter((e) => e.active && e.shift.days.length)
  const now = nowIn(timezone)

  return (
    <Card>
      <CardHeader>
        <CardTitle>График смен</CardTitle>
        <CardDescription>Часы без сотрудников на смене в среднее время ответа не входят. Пояс: {timezone}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {active.map((e) => (
            <li key={e.id} className="flex items-center gap-2">
              <span className="size-2.5 rounded-[3px]" style={{ background: colors.get(e.id) }} aria-hidden />
              {e.name} <span className="text-muted-foreground">{shiftHours(e.shift)}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col">
          {DAYS.map((name, day) => {
            const lanes = active.map((e) => ({ e, list: parts(e, day) })).filter((l) => l.list.length)
            const empty = gaps(lanes.flatMap((l) => l.list))
            const today = day === now.day
            return (
              <div key={name} className="grid grid-cols-[2rem_1fr] items-center gap-2 border-t py-2 first:border-t-0">
                <span className={cn('text-muted-foreground', today && 'font-semibold text-foreground')}>{name}</span>
                <div className="flex flex-col gap-1">
                  <div className="relative flex min-h-4 flex-col gap-0.5">
                    {HOURS.slice(1, -1).map((h) => (
                      <span key={h} className="absolute inset-y-0 w-px bg-border" style={{ left: percent(h * 60) }} aria-hidden />
                    ))}
                    {lanes.map(({ e, list }) => (
                      <div key={e.id} className="relative h-3">
                        {list.map(([from, to]) => (
                          <Tooltip key={from}>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={`${e.name}, ${clock(from)}–${clock(to % DAY)}`}
                                className="absolute inset-y-0 rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                style={{ left: percent(from), width: percent(to - from), background: colors.get(e.id) }}
                              />
                            </TooltipTrigger>
                            <TooltipContent>{e.name}: {clock(from)}–{clock(to % DAY)}</TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    ))}
                    {today && <span className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground" style={{ left: percent(now.minute) }} title="Сейчас" />}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {empty.length
                      ? `Без смены: ${empty.map(([a, b]) => (a === 0 && b === DAY ? 'весь день' : `${clock(a)}–${b === DAY ? '24:00' : clock(b)}`)).join(', ')}`
                      : 'Закрыты все сутки'}
                  </span>
                </div>
              </div>
            )
          })}
          <div className="grid grid-cols-[2rem_1fr] gap-2 text-xs text-muted-foreground" aria-hidden>
            <span />
            <span className="flex justify-between tabular-nums">{HOURS.map((h) => <span key={h}>{h}:00</span>)}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
