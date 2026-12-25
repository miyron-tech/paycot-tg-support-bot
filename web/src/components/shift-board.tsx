import { Plus } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import { ShiftForm } from '@/components/shift-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type Employee, type Role, type Shift, api } from '@/lib/api'
import { useSession } from '@/lib/context'
import { DAYS, DAY_FULL, ROLES, clock, duration, shiftDays, shiftHours } from '@/lib/format'
import { useSave } from '@/lib/queries'
import { DAY, type Mode, STEP, type Segment, coverage, drag, fromInput, pieces, sameShift, toInput } from '@/lib/shifts'
import { cn } from '@/lib/utils'

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24]
const ROLE_ORDER = Object.keys(ROLES) as Role[]
/** Сколько пикселей считать ещё нажатием, а не перетаскиванием. */
const CLICK = 4

const percent = (minutes: number) => `${(minutes / DAY) * 100}%`
const color = (i: number) => (i < 8 ? `var(--chart-${i + 1})` : 'var(--muted-foreground)')
const until = (minutes: number) => (minutes === DAY ? '24:00' : clock(minutes))
const HATCH = {
  backgroundImage:
    'repeating-linear-gradient(135deg, color-mix(in oklab, var(--destructive) 38%, transparent) 0 1.5px, transparent 1.5px 7px)',
}

type Gap = Segment<Employee>

function nowIn(timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date()).map((x) => [x.type, x.value]),
  )
  return { day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday), minute: Number(p.hour) * 60 + Number(p.minute) }
}

/** Общий фон строк: часы, окна без сотрудников и текущее время. */
function Backdrop({ gaps, now }: { gaps: Gap[]; now: number | null }) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {gaps.map((g) => <span key={g.from} className="absolute inset-y-0 opacity-45" style={{ ...HATCH, left: percent(g.from), width: percent(g.to - g.from) }} />)}
      {HOURS.map((h) => <span key={h} className={cn('absolute inset-y-0 w-px bg-border', h % 6 && 'max-sm:hidden')} style={{ left: percent(h * 60) }} />)}
      {now !== null && <span className="absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: percent(now) }} />}
    </div>
  )
}

function Track({ employee: e, day, tint, onChange, onEdit }: {
  employee: Employee; day: number; tint: string; onChange: (shift: Shift) => void; onEdit: () => void
}) {
  const active = useRef<{ mode: Mode; x: number; width: number; shift: Shift; moving: boolean } | null>(null)
  const list = pieces(e.shift, day)

  function down(event: PointerEvent<HTMLDivElement>) {
    const mode = (event.target as Element).closest<HTMLElement>('[data-mode]')?.dataset.mode as Mode | undefined
    if (!mode || event.button !== 0) return
    active.current = { mode, x: event.clientX, width: event.currentTarget.clientWidth, shift: e.shift, moving: false }
  }
  // Захват на всей строке, а не на полоске: полоска может исчезнуть, когда смена переходит через полночь.
  function move(event: PointerEvent<HTMLDivElement>) {
    const a = active.current
    if (!a) return
    const dx = event.clientX - a.x
    if (!a.moving) {
      if (Math.abs(dx) < CLICK) return
      a.moving = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    onChange(drag(a.shift, a.mode, Math.round(((dx / a.width) * DAY) / STEP) * STEP))
  }
  function up() {
    active.current = null
  }
  function key(event: KeyboardEvent) {
    const by = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key]
    if (!by) return
    event.preventDefault()
    onChange(drag(e.shift, event.shiftKey ? 'end' : 'move', by))
  }

  return (
    <div className="absolute inset-0 touch-pan-y select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {!list.length && (
        <button
          type="button" onClick={onEdit}
          className="absolute inset-x-1 inset-y-2 flex items-center justify-center gap-1.5 rounded-lg border border-dashed bg-card/80 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-3.5" aria-hidden /> {e.shift.days.length ? 'Выходной, добавить этот день' : 'Задать смену'}
        </button>
      )}
      {list.map((p) => (
        <div key={p.hasStart ? 'today' : 'tail'} className="@container absolute inset-y-2" style={{ left: percent(p.from), width: percent(p.to - p.from) }}>
          <button
            type="button" data-mode="move" onClick={onEdit} onKeyDown={key}
            aria-label={`${e.name}, смена ${shiftHours(e.shift)}. Стрелки двигают смену, Shift и стрелки меняют конец, Enter открывает настройку.`}
            className={cn(
              'absolute inset-0 cursor-grab overflow-hidden px-1 text-xs font-medium whitespace-nowrap tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
              p.hasStart && 'rounded-l-lg', p.hasEnd && 'rounded-r-lg',
            )}
            style={{ background: `color-mix(in oklab, ${tint} 28%, var(--card))`, boxShadow: `inset 0 -3px ${tint}` }}
          >
            <span className="hidden @min-[5.5rem]:inline">{shiftHours(e.shift)}</span>
          </button>
          {p.hasStart && <Handle mode="start" tint={tint} className="left-0" onClick={onEdit} />}
          {p.hasEnd && <Handle mode="end" tint={tint} className="right-0" onClick={onEdit} />}
        </div>
      ))}
    </div>
  )
}

const Handle = ({ mode, tint, className, onClick }: { mode: Mode; tint: string; className: string; onClick: () => void }) => (
  <span
    data-mode={mode} aria-hidden onClick={onClick}
    className={cn('absolute inset-y-0 z-10 flex w-3 cursor-ew-resize items-center justify-center pointer-coarse:w-5', className)}
  >
    <span className="h-4 w-1 rounded-full" style={{ background: tint }} />
  </span>
)

export function ShiftBoard({ employees }: { employees: Employee[] }) {
  const { timezone } = useSession()
  const now = nowIn(timezone)
  const [day, setDay] = useState(now.day)
  const [drafts, setDrafts] = useState<Record<number, Shift>>({})
  const [editing, setEditing] = useState<number | null>(null)

  // Порядок по ID: цвет человека не меняется, когда других переименовали или отправили в архив.
  const colors = new Map(employees.toSorted((a, b) => a.id - b.id).map((e, i) => [e.id, color(i)]))
  const people = employees
    .filter((e) => e.active)
    .toSorted((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
    .map((e) => ({ ...e, saved: e.shift, shift: drafts[e.id] ?? e.shift }))
  const changed = people.filter((e) => !sameShift(e.shift, e.saved))
  const week = DAYS.map((_, i) => coverage(people, i))
  const segments = week[day]
  const gaps = segments.filter((s) => !s.people.length)
  const edited = people.find((e) => e.id === editing)

  const change = (id: number, shift: Shift) => setDrafts((all) => ({ ...all, [id]: shift }))
  const save = useSave(
    () => Promise.all(changed.map((e) => api('PATCH', `employees/${e.id}`, { shift: toInput(e.shift) }))),
    'Смены сохранены, статистика пересчитана',
  )

  const row = 'sm:grid sm:grid-cols-[11rem_1fr] sm:items-stretch sm:gap-3'
  return (
    <Card className="overflow-visible">
      <CardHeader>
        <CardTitle>График смен</CardTitle>
        <CardDescription>
          Двигайте полоску или тяните её за край, по нажатию откроются точное время и дни. Штриховка: на смене никого, это время в
          среднее не входит. Пояс: {timezone}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid grid-cols-7 gap-1 sm:gap-2" role="group" aria-label="День недели">
          {week.map((list, i) => {
            const empty = list.filter((s) => !s.people.length).reduce((sum, s) => sum + s.to - s.from, 0)
            const note = empty ? `окно ${duration(empty * 60)}` : 'закрыт'
            return (
              <button
                key={DAYS[i]} type="button" aria-pressed={i === day} aria-label={`${DAY_FULL[i]}, ${note}`} onClick={() => setDay(i)}
                className={cn(
                  'flex min-w-0 flex-col gap-1.5 rounded-lg border p-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring max-sm:items-center',
                  i === day && 'border-primary bg-muted',
                )}
              >
                <span className={cn('text-sm', i === now.day && 'font-semibold underline underline-offset-4')}>{DAYS[i]}</span>
                <span className="relative h-1.5 w-full overflow-hidden rounded-full bg-destructive/25" aria-hidden>
                  {list.filter((s) => s.people.length).map((s) => (
                    <span key={s.from} className="absolute inset-y-0 bg-chart-1" style={{ left: percent(s.from), width: percent(s.to - s.from) }} />
                  ))}
                </span>
                <span className="truncate text-xs text-muted-foreground max-sm:hidden">{note}</span>
              </button>
            )
          })}
        </div>

        <div>
          <div className={cn(row, 'text-xs text-muted-foreground')} aria-hidden>
            <span className="max-sm:hidden" />
            <div className="relative h-5 tabular-nums">
              {HOURS.map((h) => (
                <span
                  key={h} style={{ left: percent(h * 60) }}
                  className={cn('absolute', h % 6 && 'max-sm:hidden', h === 24 ? '-translate-x-full' : h > 0 && '-translate-x-1/2')}
                >
                  {h}:00
                </span>
              ))}
            </div>
          </div>
          {people.map((e) => (
            <div key={e.id} className={cn(row, 'border-t max-sm:pt-2')}>
              <div className="flex min-w-0 gap-2 sm:flex-col sm:justify-center sm:gap-0 max-sm:items-baseline">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: colors.get(e.id) }} aria-hidden />
                  <span className="truncate">{e.name}</span>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {ROLES[e.role]}{e.shift.days.length > 0 && `, ${shiftDays(e.shift)}`}
                </span>
              </div>
              <div className="relative h-13">
                <Backdrop gaps={gaps} now={day === now.day ? now.minute : null} />
                <Track employee={e} day={day} tint={colors.get(e.id)!} onChange={(shift) => change(e.id, shift)} onEdit={() => setEditing(e.id)} />
              </div>
            </div>
          ))}
          <div className={cn(row, 'border-t max-sm:pt-2')}>
            <span className="flex items-center text-sm font-medium">Всего на смене</span>
            <div className="relative h-11">
              {segments.map((s) => {
                const names = s.people.map((p) => p.name).join(', ') || 'никого'
                return (
                  <span
                    key={s.from} title={`${clock(s.from)}–${until(s.to)}: ${names}`}
                    className="absolute inset-y-2 flex items-center justify-center overflow-hidden border-x border-card text-xs font-medium whitespace-nowrap tabular-nums"
                    style={{
                      left: percent(s.from), width: percent(s.to - s.from),
                      ...(s.people.length ? { background: `color-mix(in oklab, var(--chart-1) ${Math.min(s.people.length, 4) * 16 + 4}%, var(--card))` } : HATCH),
                    }}
                  >
                    {s.people.length || <span className="rounded bg-card px-1 text-destructive">0</span>}
                  </span>
                )
              })}
            </div>
          </div>
        </div>

        <p className="text-sm" aria-live="polite">
          <span className="font-medium">{DAY_FULL[day]}:</span>{' '}
          {gaps.length
            ? <>никого на смене {gaps.map((g) => `${clock(g.from)}–${until(g.to)}`).join(', ')}</>
            : 'на смене всегда кто-то есть'}
        </p>

        {changed.length > 0 && (
          <div className="sticky bottom-24 z-20 grid grid-cols-2 items-center gap-2 sm:flex rounded-xl border bg-popover p-3 shadow-lg md:bottom-4">
            <span className="mr-auto min-w-0 text-sm max-sm:col-span-2">Не сохранено: {changed.map((e) => e.name).join(', ')}</span>
            <Button variant="outline" className="h-10" disabled={save.isPending} onClick={() => setDrafts({})}>Отменить</Button>
            <Button className="h-10" disabled={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => setDrafts({}) })}>Сохранить</Button>
          </div>
        )}
      </CardContent>

      <Dialog open={Boolean(edited)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{edited?.name}</DialogTitle>
            <DialogDescription>Часы и дни смены. Изменение сначала появится на графике, потом его нужно сохранить.</DialogDescription>
          </DialogHeader>
          {edited && (
            <ShiftForm
              initial={edited.shift.days.length ? { ...edited.shift, days: [...new Set([...edited.shift.days, ...(pieces(edited.shift, day).length ? [] : [day])])] } : undefined}
              busy={false} submit="Применить"
              onSubmit={(input) => {
                change(edited.id, fromInput(input))
                setEditing(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
