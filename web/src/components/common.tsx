import type { UseQueryResult } from '@tanstack/react-query'
import { ArrowLeft, type LucideIcon, RefreshCw } from 'lucide-react'
import { type ReactNode, Suspense, lazy } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Hour, Period, Point, Stats } from '@/lib/api'
import { usePeriod } from '@/lib/context'
import { duration, initials } from '@/lib/format'
import { cn } from '@/lib/utils'

// Библиотека графиков тяжёлая, грузим её отдельно от остального.
const LazyCharts = lazy(() => import('@/components/response-chart'))
export function Charts({ series, hours }: { series: Point[]; hours: Hour[] }) {
  const [period] = usePeriod()
  return (
    <Suspense fallback={<Skeleton className="h-80 rounded-xl" />}>
      <LazyCharts series={series} hours={hours} today={period === 'd'} />
    </Suspense>
  )
}

export const PERIODS: Record<Period, string> = { d: 'Сегодня', w: '7 дней', m: '30 дней', a: 'Всё время' }

export function PeriodTabs() {
  const [period, setPeriod] = usePeriod()
  return (
    <Tabs value={period} onValueChange={(v) => setPeriod(v as Period)} className="w-full sm:w-fit">
      <TabsList className="w-full max-sm:h-10! sm:w-auto" aria-label="Период">
        {Object.entries(PERIODS).map(([value, label]) => (
          <TabsTrigger key={value} value={value} className="px-3">{label}</TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}

export function Page({ title, back, actions, children }: {
  title: ReactNode; back?: string; actions?: ReactNode; children: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:gap-6 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {back && (
            <Button variant="ghost" size="icon" asChild className="-ml-2 max-md:size-10">
              <Link to={back} aria-label="Назад"><ArrowLeft /></Link>
            </Button>
          )}
          <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        {actions}
      </header>
      {children}
    </div>
  )
}

/** Загрузка и ошибка в одном месте; при обновлении старые данные остаются на экране. */
export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.error) {
    return (
      <Empty title="Не удалось загрузить" text={query.error.message}>
        <Button variant="outline" onClick={() => query.refetch()}><RefreshCw /> Повторить</Button>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Загрузка">
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  )
}

export function Empty({ icon: Icon, title, text, children }: {
  icon?: LucideIcon; title: string; text?: ReactNode; children?: ReactNode
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
        {Icon && <Icon className="size-8 text-muted-foreground" aria-hidden />}
        <div className="flex max-w-md flex-col gap-1">
          <p className="text-base font-medium">{title}</p>
          {text && <p className="text-muted-foreground">{text}</p>}
        </div>
        {children}
      </CardContent>
    </Card>
  )
}

export function Person({ name, note, className }: { name: string; note?: ReactNode; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-3', className)}>
      <Avatar aria-hidden><AvatarFallback>{initials(name)}</AvatarFallback></Avatar>
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{name}</span>
        {note && <span className="truncate text-xs text-muted-foreground">{note}</span>}
      </span>
    </span>
  )
}

export function StatCards({ stats, delta }: { stats: Stats; delta?: ReactNode }) {
  const cards: [string, string, ReactNode][] = [
    ['Среднее', duration(stats.avg), delta],
    ['Медиана', duration(stats.median), 'половина ответов быстрее'],
    ['Минимум', duration(stats.min), 'самый быстрый ответ'],
    ['Максимум', duration(stats.max), 'самый долгий ответ'],
    ['Ответов', stats.count.toLocaleString('ru'), stats.offShift > 0 && `и ещё ${stats.offShift} вне смены, в среднее не входят`],
  ]
  return (
    <dl className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-5">
      {cards.map(([label, value, note], i) => (
        <Card key={label} className={cn('gap-1', i === 0 && 'max-lg:col-span-2')}>
          <CardContent className="flex flex-col gap-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn('font-semibold tracking-tight whitespace-nowrap', i === 0 ? 'text-3xl lg:text-2xl' : 'text-xl sm:text-2xl')}>{value}</dd>
            {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
          </CardContent>
        </Card>
      ))}
    </dl>
  )
}
