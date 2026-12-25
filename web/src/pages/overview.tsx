import { ArrowDown, ArrowUp, ChevronRight, CircleCheck, Moon, UsersRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Charts, Empty, Loaded, Page, PeriodTabs, StatCards } from '@/components/common'
import { PeopleTable } from '@/components/people-table'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Overview, Period } from '@/lib/api'
import { usePeriod, useSession } from '@/lib/context'
import { dateTime, plural } from '@/lib/format'
import { useApi } from '@/lib/queries'
import { cn } from '@/lib/utils'

const BEFORE: Record<Period, string> = { d: 'вчера к этому часу', w: 'за прошлые 7 дней', m: 'за прошлые 30 дней', a: '' }

function Delta({ data, period }: { data: Overview; period: Period }) {
  const [now, before] = [data.stats.avg, data.previous?.avg]
  if (now === null || !before) return null
  const change = Math.round(((now - before) / before) * 100)
  if (!change) return <>как и {BEFORE[period]}</>
  const Icon = change < 0 ? ArrowDown : ArrowUp
  return (
    <>
      <span className={cn('font-medium', change < 0 ? 'text-good' : 'text-destructive')}>
        <Icon className="inline size-3 align-[-1px]" aria-hidden /> на {Math.abs(change)}% {change < 0 ? 'быстрее' : 'дольше'},
      </span>{' '}
      чем {BEFORE[period]}
    </>
  )
}

function Duty({ duty }: { duty: Overview['duty'] }) {
  const { timezone } = useSession()
  const names = duty.people.map((p) => p.name).join(', ')
  return (
    <Card size="sm">
      <CardContent className="flex items-center gap-3">
        {duty.now ? <CircleCheck className="size-5 shrink-0 text-good" aria-hidden /> : <Moon className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
        <p className="min-w-0">
          {duty.now && <><span className="font-medium">Сейчас на смене:</span> {names}</>}
          {!duty.now && duty.start && (
            <><span className="font-medium">Сейчас никого нет на смене.</span> Следующая: {names}, {dateTime(duty.start, timezone)}</>
          )}
          {!duty.start && 'Активных сотрудников нет.'}
        </p>
      </CardContent>
    </Card>
  )
}

export function OverviewPage() {
  const [period] = usePeriod()
  const query = useApi<Overview>(`overview?period=${period}`, 60_000)
  return (
    <Page title="Обзор" actions={<PeriodTabs />}>
      <Loaded query={query}>
        {(data) => !data.hasEmployees ? (
          <Empty
            icon={UsersRound} title="Добавьте сотрудников поддержки"
            text="Бот начнёт считать время ответа, как только узнает, кто отвечает клиентам и в какие часы."
          >
            <Button asChild><Link to="/employees">Перейти к команде</Link></Button>
          </Empty>
        ) : (
          <>
            <Duty duty={data.duty} />
            <StatCards stats={data.stats} delta={<Delta data={data} period={period} />} />
            {data.waiting > 0 && (
              <Button variant="outline" asChild className="h-11 justify-between px-4">
                <Link to="/waiting">Ответа ждут {plural(data.waiting, 'клиент', 'клиента', 'клиентов')} <ChevronRight /></Link>
              </Button>
            )}
            <Charts series={data.series} hours={data.hours} />
            <div className="grid gap-4 lg:gap-6">
              <Card className="pb-0">
                <CardHeader>
                  <CardTitle>Команда</CardTitle>
                  <CardDescription>От самых быстрых</CardDescription>
                </CardHeader>
                <CardContent className="px-0"><PeopleTable rows={data.employees} to="/employees" label="Сотрудник" /></CardContent>
              </Card>
              <Card className="pb-0">
                <CardHeader>
                  <CardTitle>Дольше всех ждали</CardTitle>
                  <CardDescription>Клиенты с самым большим средним</CardDescription>
                  <CardAction><Button variant="ghost" size="sm" asChild><Link to="/clients">Все</Link></Button></CardAction>
                </CardHeader>
                <CardContent className="px-0"><PeopleTable rows={data.slowest} to="/clients" label="Клиент" /></CardContent>
              </Card>
            </div>
          </>
        )}
      </Loaded>
    </Page>
  )
}
