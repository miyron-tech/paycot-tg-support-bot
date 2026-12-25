import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Role, Shift, ShiftInput } from '@/lib/api'
import { useSession } from '@/lib/context'
import { DAYS, DAY_FULL, ROLES, clock } from '@/lib/format'

const WEEKDAYS = ['0', '1', '2', '3', '4']
const EVERY_DAY = [...WEEKDAYS, '5', '6']

export function RolePicker({ value, onChange, disabled }: { value: Role; onChange: (role: Role) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <Label id="role">Роль</Label>
      <ToggleGroup
        type="single" variant="outline" spacing={1} value={value} disabled={disabled} aria-labelledby="role" className="grid w-full grid-cols-3"
        onValueChange={(role) => role && onChange(role as Role)}
      >
        {Object.entries(ROLES).map(([role, name]) => (
          <ToggleGroupItem
            key={role} value={role}
            className="h-10 w-full min-w-0 px-0 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            {name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

export function ShiftForm({ initial, busy, submit, onSubmit }: {
  initial?: Shift; busy: boolean; submit: string; onSubmit: (shift: ShiftInput) => void
}) {
  const { timezone } = useSession()
  const [start, setStart] = useState(initial?.days.length ? clock(initial.start) : '09:00')
  const [end, setEnd] = useState(initial?.days.length ? clock(initial.end) : '18:00')
  const [days, setDays] = useState(initial ? initial.days.map(String) : WEEKDAYS)

  const hint = !start || !end ? '' : start === end
    ? 'Смена длится сутки.'
    : end < start ? 'Смена заканчивается на следующий день.' : ''

  function save(e: FormEvent) {
    e.preventDefault()
    onSubmit(days.length ? { start, end, days: days.map(Number).sort((a, b) => a - b) } : null)
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="shift-start">Начало</Label>
          <Input id="shift-start" type="time" required value={start} onChange={(e) => setStart(e.target.value)} className="h-10" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="shift-end">Конец</Label>
          <Input id="shift-end" type="time" required value={end} onChange={(e) => setEnd(e.target.value)} className="h-10" />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label id="shift-days">Дни начала смены</Label>
          <span className="flex gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDays(WEEKDAYS)}>Будни</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setDays(EVERY_DAY)}>Все</Button>
          </span>
        </div>
        <ToggleGroup type="multiple" variant="outline" spacing={1} value={days} onValueChange={setDays} aria-labelledby="shift-days" className="grid w-full grid-cols-7">
          {DAYS.map((day, i) => (
            <ToggleGroupItem
              key={day} value={String(i)} aria-label={DAY_FULL[i]}
              className="h-10 w-full min-w-0 px-0 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              {day}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <p className="text-xs text-muted-foreground">
        {days.length ? hint : 'Дни не выбраны: ответы закрывают вопросы клиентов, но в среднее время не входят.'} Время в поясе {timezone}. Новая смена применится ко всей истории сотрудника.
      </p>
      <Button type="submit" size="lg" className="h-10" disabled={busy}>
        {submit}{!days.length && ' без смены'}
      </Button>
    </form>
  )
}
