import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { Empty, Loaded, Page, PeopleTable, PeriodTabs, StatCards, ResponseChart } from '@/components/common'
import { RolePicker, ShiftForm } from '@/components/shift-form'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { type Details, type Employee, type Role, type ShiftInput, api } from '@/lib/api'
import { usePeriod } from '@/lib/context'
import { useApi, useSave } from '@/lib/queries'

function Manage({ employee: e }: { employee: Employee }) {
  const navigate = useNavigate()
  const path = `employees/${e.id}`
  const shift = useSave((value: ShiftInput) => api('PATCH', path, { shift: value }), 'Смена сохранена, статистика пересчитана')
  const role = useSave((value: Role) => api('PATCH', path, { role: value }), 'Роль сохранена')
  const archive = useSave((active: boolean) => api('PATCH', path, { active }), e.active ? 'Сотрудник в архиве' : 'Сотрудник возвращён')
  const remove = useSave(async () => {
    await api('DELETE', path)
    await navigate('/employees', { replace: true })
  }, 'Сотрудник удалён')

  return (
    <Card>
      <CardHeader>
        <CardTitle>Роль и смена</CardTitle>
        <CardDescription>
          {e.id < 0 ? `@${e.username}: ещё не писал в чатах с ботом, узнаем по нику` : `${e.username ? `@${e.username}, ` : ''}ID ${e.id}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <RolePicker value={e.role} disabled={role.isPending} onChange={role.mutate} />
        <ShiftForm key={JSON.stringify(e.shift)} initial={e.shift} busy={shift.isPending} submit="Сохранить смену" onSubmit={shift.mutate} />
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
      </CardContent>
    </Card>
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
      back="/employees" actions={<PeriodTabs />}
      title={<>{employee?.name ?? 'Сотрудник'} {employee && !employee.active && <Badge variant="outline">В архиве</Badge>}</>}
    >
      <Loaded query={details}>
        {({ stats, series, rows }) => (
          <>
            <StatCards stats={stats} />
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:gap-6">
              <ResponseChart series={series} />
              {employee && <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1"><Manage employee={employee} /></div>}
              <Card className="pb-0">
                <CardHeader>
                  <CardTitle>По клиентам</CardTitle>
                  <CardDescription>От самых долгих ответов</CardDescription>
                </CardHeader>
                <CardContent className="px-0"><PeopleTable rows={rows} to="/clients" label="Клиент" /></CardContent>
              </Card>
            </div>
          </>
        )}
      </Loaded>
    </Page>
  )
}
