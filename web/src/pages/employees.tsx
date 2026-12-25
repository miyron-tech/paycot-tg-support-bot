import { Plus, Search, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Empty, Loaded, Page, PeriodTabs, Person } from '@/components/common'
import { ShiftForm } from '@/components/shift-form'
import { ShiftSchedule } from '@/components/shift-schedule'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { type Employee, type Person as PersonData, type ShiftInput, api } from '@/lib/api'
import { usePeriod } from '@/lib/context'
import { duration, plural, shiftDays, shiftHours } from '@/lib/format'
import { useApi, useSave } from '@/lib/queries'
import { cn } from '@/lib/utils'

const MAX_SHOWN = 50

function AddEmployee() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="max-md:h-10"><Plus /> Добавить</Button></DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <AddEmployeeForm onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function AddEmployeeForm({ onDone }: { onDone: () => void }) {
  const people = useApi<PersonData[]>('candidates')
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<PersonData | null>(null)
  const save = useSave(
    (shift: ShiftInput) => api('POST', 'employees', { id: chosen!.id, shift }),
    'Сотрудник добавлен, статистика пересчитана',
  )

  if (chosen) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Смена</DialogTitle>
          <DialogDescription>Когда этот сотрудник отвечает клиентам.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2 rounded-lg border p-2">
          <Person name={chosen.name} note={chosen.username ? `@${chosen.username}` : `ID ${chosen.id}`} />
          <Button variant="ghost" size="sm" onClick={() => setChosen(null)}>Другой</Button>
        </div>
        <ShiftForm busy={save.isPending} submit="Добавить сотрудника" onSubmit={(shift) => save.mutate(shift, { onSuccess: onDone })} />
      </>
    )
  }

  const text = search.trim().toLowerCase().replace(/^@/, '')
  return (
    <>
      <DialogHeader>
        <DialogTitle>Кого добавить?</DialogTitle>
        <DialogDescription>Здесь все, кто писал в чатах с ботом. Если человека нет, введите его Telegram ID или отправьте боту /add.</DialogDescription>
      </DialogHeader>
      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Имя, @ник или ID" aria-label="Поиск" className="h-10 pl-9" />
      </div>
      <Loaded query={people}>
        {(all) => {
          const found = all.filter((p) => `${p.name} ${p.username ?? ''} ${p.id}`.toLowerCase().includes(text))
          const id = /^\d{5,15}$/.test(text) && !found.some((p) => p.id === Number(text)) ? Number(text) : null
          return (
            <div className="flex max-h-72 flex-col overflow-y-auto">
              {id && (
                <button type="button" onClick={() => setChosen({ id, name: String(id), username: null })} className="rounded-lg p-2 text-left outline-none hover:bg-muted focus-visible:bg-muted">
                  <Person name={`Добавить по ID ${id}`} note="Имя появится, когда человек напишет в чат" />
                </button>
              )}
              {found.slice(0, MAX_SHOWN).map((p) => (
                <button type="button" key={p.id} onClick={() => setChosen(p)} className="rounded-lg p-2 text-left outline-none hover:bg-muted focus-visible:bg-muted">
                  <Person name={p.name} note={p.username ? `@${p.username}` : `ID ${p.id}`} />
                </button>
              ))}
              {found.length > MAX_SHOWN && <p className="p-2 text-xs text-muted-foreground">И ещё {found.length - MAX_SHOWN}. Уточните поиск.</p>}
              {!found.length && !id && <p className="py-6 text-center text-muted-foreground">Никого не нашли.</p>}
            </div>
          )
        }}
      </Loaded>
    </>
  )
}

export function EmployeesPage() {
  const [period] = usePeriod()
  const query = useApi<Employee[]>(`employees?period=${period}`, 60_000)
  return (
    <Page title="Команда" actions={<AddEmployee />}>
      <Loaded query={query}>
        {(employees) => !employees.length ? (
          <Empty icon={UsersRound} title="Пока никого нет" text="Добавьте сотрудников и их смены. Вся уже собранная переписка посчитается сразу." />
        ) : (
          <>
            <PeriodTabs />
            <Card className="gap-0 divide-y py-0">
              {employees.map((e) => (
                <Link
                  key={e.id} to={`/employees/${e.id}`}
                  className={cn('flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted', !e.active && 'text-muted-foreground')}
                >
                  <Person className="flex-1" name={e.name} note={<>
                    {(e.onShift || !e.active) && <span className="sm:hidden">{e.active ? <span className="text-good">На смене</span> : 'В архиве'} · </span>}
                    {shiftHours(e.shift)}, {shiftDays(e.shift)}
                  </>} />
                  {e.onShift && <Badge variant="secondary" className="max-sm:hidden"><span className="size-1.5 rounded-full bg-good" aria-hidden /> На смене</Badge>}
                  {!e.active && <Badge variant="outline" className="max-sm:hidden">В архиве</Badge>}
                  <span className="flex min-w-20 flex-col text-right">
                    <span className="font-medium whitespace-nowrap tabular-nums">{duration(e.stats.avg)}</span>
                    <span className="text-xs text-muted-foreground">{plural(e.stats.count, 'ответ', 'ответа', 'ответов')}</span>
                  </span>
                </Link>
              ))}
            </Card>
            {employees.some((e) => e.active) && <ShiftSchedule employees={employees} />}
          </>
        )}
      </Loaded>
    </Page>
  )
}
