import { type ReactElement, type ReactNode, useState } from 'react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Hour, Point } from '@/lib/api'
import { duration, plural, pointLabel } from '@/lib/format'

const STEPS = [5, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400]

/** Круглые деления оси: 0, 5 мин, 10 мин, а не 0, 250 сек, 500 сек. */
function ticks(max: number): number[] {
  const step = STEPS.find((s) => max / s <= 4) ?? Math.ceil(max / 4 / 86400) * 86400
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step)
}

/** Коротко для оси. Пробел неразрывный, иначе подпись переносится и обрезается. */
const axisLabel = (s: number) => {
  if (!s) return '0'
  if (s < 60) return `${s}\u00a0с`
  if (s < 7200 && s % 3600) return `${s / 60}\u00a0мин`
  return s < 86400 ? `${s / 3600}\u00a0ч` : `${s / 86400}\u00a0д`
}

const answers = (n: number) => plural(n, 'ответ', 'ответа', 'ответов')
const hourRange = (h: number) => `${h}:00–${h + 1}:00`

function Tip<T>({ active, payload, children }: { active?: boolean; payload?: readonly { payload?: T }[]; children: (row: T) => ReactNode }) {
  const row = active ? payload?.[0]?.payload : undefined
  if (!row) return null
  return <div className="rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">{children(row)}</div>
}

function Bars({ data, x, y, label, tip }: {
  data: object[]; x: string; y: string; label: (value: string | number) => string; tip: ReactElement
}) {
  const time = y !== 'count'
  const axis = ticks(Math.max(0, ...data.map((row) => (row as Record<string, number | null>)[y] ?? 0)))
  return (
    <ChartContainer config={{ [y]: { color: 'var(--chart-1)' } }} className="aspect-auto h-56 w-full md:h-64" aria-hidden>
      <BarChart data={data} margin={{ left: 0, right: 0, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey={x} tickFormatter={label} tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
        <YAxis
          width={52} tickLine={false} axisLine={false} allowDecimals={false}
          {...(time && { tickFormatter: axisLabel, ticks: axis, domain: [0, axis[axis.length - 1]] })}
        />
        <ChartTooltip content={tip} />
        <Bar dataKey={y} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )
}

const Nothing = () => <p className="py-12 text-center text-muted-foreground">За этот период ответов нет.</p>

export function SeriesChart({ series }: { series: Point[] }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Как менялось время ответа</CardTitle>
        <CardDescription>Среднее по дате, когда клиент написал</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto">
        {series.some((p) => p.count) ? (
          <>
            <Bars
              data={series} x="at" y="avg" label={(at) => pointLabel(String(at))}
              tip={<Tip<Point>>{(p) => (
                <>
                  <p className="text-muted-foreground">{pointLabel(p.at, true)}</p>
                  <p className="text-sm font-medium">{duration(p.avg)}</p>
                  <p className="text-muted-foreground">{answers(p.count)}</p>
                </>
              )}</Tip>}
            />
            <div className="sr-only"><table>
              <caption>Среднее время ответа</caption>
              <tbody>
                {series.filter((p) => p.count).map((p) => (
                  <tr key={p.at}><th scope="row">{pointLabel(p.at, true)}</th><td>{duration(p.avg)}</td></tr>
                ))}
              </tbody>
            </table></div>
          </>
        ) : <Nothing />}
      </CardContent>
    </Card>
  )
}

const METRICS = { avg: 'Среднее', median: 'Медиана', count: 'Ответов' }
type Metric = keyof typeof METRICS

export function HoursChart({ hours }: { hours: Hour[] }) {
  const [metric, setMetric] = useState<Metric>('avg')
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>По часам суток</CardTitle>
        <CardDescription>В котором часу клиент написал</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto flex flex-col gap-3">
        {hours.some((h) => h.count) ? (
          <>
            <Tabs value={metric} onValueChange={(v) => setMetric(v as Metric)}>
              <TabsList className="w-full max-sm:h-10! sm:w-fit" aria-label="Что показать по часам">
                {Object.entries(METRICS).map(([key, name]) => <TabsTrigger key={key} value={key} className="px-3">{name}</TabsTrigger>)}
              </TabsList>
            </Tabs>
            <Bars
              data={hours} x="hour" y={metric} label={(h) => `${h}:00`}
              tip={<Tip<Hour>>{(h) => (
                <>
                  <p className="text-muted-foreground">{hourRange(h.hour)}, {answers(h.count)}</p>
                  {h.count > 0 && (
                    <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 tabular-nums [&_dd]:text-right [&_dd]:font-medium">
                      <dt>Среднее</dt><dd>{duration(h.avg)}</dd>
                      <dt>Медиана</dt><dd>{duration(h.median)}</dd>
                      <dt>Минимум</dt><dd>{duration(h.min)}</dd>
                      <dt>Максимум</dt><dd>{duration(h.max)}</dd>
                    </dl>
                  )}
                </>
              )}</Tip>}
            />
            <div className="sr-only"><table>
              <caption>Время ответа по часам суток</caption>
              <thead><tr><th>Час</th><th>Ответов</th><th>Среднее</th><th>Медиана</th><th>Минимум</th><th>Максимум</th></tr></thead>
              <tbody>
                {hours.filter((h) => h.count).map((h) => (
                  <tr key={h.hour}>
                    <th scope="row">{hourRange(h.hour)}</th><td>{h.count}</td>
                    <td>{duration(h.avg)}</td><td>{duration(h.median)}</td><td>{duration(h.min)}</td><td>{duration(h.max)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        ) : <Nothing />}
      </CardContent>
    </Card>
  )
}

/** За сегодня динамика и так почасовая, поэтому остаётся один график. */
export default function Charts({ series, hours, today }: { series: Point[]; hours: Hour[]; today: boolean }) {
  if (today) return <HoursChart hours={hours} />
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
      <SeriesChart series={series} />
      <HoursChart hours={hours} />
    </div>
  )
}
