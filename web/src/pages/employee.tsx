import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Settings2, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { Charts, Empty, Loaded, Page, PeriodTabs, StatCards } from '@/components/common'
import { PeopleTable } from '@/components/people-table'
import { RolePicker, ShiftForm } from '@/components/shift-form'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { type Details, type Employee, type Role, type ShiftInput, api, botInfo } from '@/lib/api'
import { usePeriod } from '@/lib/context'
import { ROLES, shiftLabel } from '@/lib/format'
import { useApi, useSave } from '@/lib/queries'

function Manage({ employee: e }: { employee: Employee }) {
  const navigate = useNavigate()
  const bot = useQuery({ queryKey: ['bot'], queryFn: botInfo }).data?.bot
  const path = `employees/${e.id}`
  const shift = useSave((value: ShiftInput) => api('PATCH', path, { shift: value }), 'Смена сохранена, статистика пересчитана')
  const role = useSave((value: Role) => api('PATCH', path, { role: value }), 'Роль сохранена')
  const archive = useSave((active: boolean) => api('PATCH', path, { active }), e.active ? 'Сотрудник в архиве' : 'Сотрудник возвращён')
  const remove = useSave(async () => {
    await api('DELETE', path)
    await navigate('/employees', { replace: true })
  }, 'Сотрудник удалён')

  return (
    <>
      <DialogHeader>
        <DialogTitle>Роль и смена</DialogTitle>
        <DialogDescription>
          {e.id < 0 ? `@${e.username}: ещё не писал в чатах с ботом, узнаем по нику` : `${e.username ? `@${e.username}, ` : ''}ID ${e.id}`}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <RolePicker value={e.role} disabled={role.isPending} onChange={role.mutate} />
        <ShiftForm key={JSON.stringify(e.shift)} initial={e.shift} busy={shift.isPending} submit="Сохранить смену" onSubmit={shift.mutate} />
        <p className="border-t pt-4 text-sm text-muted-foreground">
          {e.reachable
            ? 'За 15 минут до смены бот пишет сотруднику, какие клиенты ждут ответа.'
            : <>Напоминания перед сменой выключены. Сотруднику нужно один раз открыть {bot ? <a className="font-medium text-foreground underline underline-offset-4" href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">@{bot}</a> : 'бота'} и нажать Start.</>}
        </p>
        <div className="grid grid-cols-2 gap-2 border-t pt-4">
          <Button variant="outline" className="h-10" disabled={archive.isPending} onClick={() => archive.mutate(!e.active)}>
            {e.active ? <><Archive /> В архив</> : <><ArchiveRestore /> Вернуть</>}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="destructive" className="h-10"><Trash2 /> Удалить</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Удалить сотрудника «{e.name}»?</AlertDialogTitle>
                <AlertDialogDescription>
                  Все его сообщения, включая прошлые, станут считаться сообщениями клиента. Удаляйте, только если добавили
                  человека по ошибке. Если он уволился, отправьте его в архив: статистика сохранится.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Отмена</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => remove.mutate(undefined)}>Удалить</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </>
  )
}

export function EmployeePage() {
  const id = Number(useParams().id)
  const [period] = usePeriod()
  const list = useApi<Employee[]>(`employees?period=${period}`)
  const details = useApi<Details>(`employees/${id}?period=${period}`, 60_000)
  const employee = list.data?.find((e) => e.id === id)

  if (list.data && !employee) {
    return <Page title="Сотрудник" back="/employees"><Empty title="Сотрудник не найден" text="Возможно, его удалили." /></Page>
  }
  return (
    <Page
      back="/employees" actions={<>
        {employee && (
          <Dialog>
            <DialogTrigger asChild><Button variant="outline" className="max-md:h-10 sm:order-last"><Settings2 /> Настроить</Button></DialogTrigger>
            <DialogContent className="max-h-[92dvh] overflow-y-auto"><Manage employee={employee} /></DialogContent>
          </Dialog>
        )}
        <div className="max-sm:w-full sm:ml-auto"><PeriodTabs /></div>
      </>}
      title={<>{employee?.name ?? 'Сотрудник'} {employee && !employee.active && <Badge variant="outline">В архиве</Badge>}</>}
    >
      <Loaded query={details}>
        {({ stats, series, hours, rows }) => (
          <>
            {employee && (
              <p className="-mt-2 text-muted-foreground md:-mt-4">
                {ROLES[employee.role]}, {shiftLabel(employee.shift)}{employee.onShift && <>, <span className="text-good">на смене</span></>}
              </p>
            )}
            <StatCards stats={stats} />
            <Charts series={series} hours={hours} />
            <Card className="pb-0">
              <CardHeader>
                <CardTitle>По клиентам</CardTitle>
                <CardDescription>От самых долгих ответов</CardDescription>
              </CardHeader>
              <CardContent className="px-0"><PeopleTable rows={rows} to="/clients" label="Клиент" /></CardContent>
            </Card>
          </>
        )}
      </Loaded>
    </Page>
  )
}
