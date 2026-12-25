import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import type { Point } from '@/lib/api'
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

function Tip({ active, payload }: { active?: boolean; payload?: readonly { payload?: Point }[] }) {
  const point = active ? payload?.[0]?.payload : undefined
  if (!point) return null
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="text-muted-foreground">{pointLabel(point.at, true)}</p>
      <p className="text-sm font-medium">{duration(point.avg)}</p>
      <p className="text-muted-foreground">{plural(point.count, 'ответ', 'ответа', 'ответов')}</p>
    </div>
  )
}

export default function ResponseChart({ series }: { series: Point[] }) {
  const max = Math.max(0, ...series.map((p) => p.avg ?? 0))
  const axis = ticks(max)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Как менялось время ответа</CardTitle>
        <CardDescription>Среднее по времени, когда клиент написал</CardDescription>
      </CardHeader>
      <CardContent>
        {series.some((p) => p.count) ? (
          <>
            <ChartContainer config={{ avg: { label: 'Среднее', color: 'var(--chart-1)' } }} className="aspect-auto h-56 w-full md:h-72" aria-hidden>
              <BarChart data={series} margin={{ left: 0, right: 0, top: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="at" tickFormatter={(at: string) => pointLabel(at)} tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                <YAxis width={52} tickFormatter={axisLabel} ticks={axis} domain={[0, axis[axis.length - 1]]} tickLine={false} axisLine={false} />
                <ChartTooltip content={<Tip />} />
                <Bar dataKey="avg" fill="var(--color-avg)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
            <table className="sr-only">
              <caption>Среднее время ответа</caption>
              <tbody>
                {series.filter((p) => p.count).map((p) => (
                  <tr key={p.at}><th scope="row">{pointLabel(p.at, true)}</th><td>{duration(p.avg)}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="py-12 text-center text-muted-foreground">За этот период ответов нет.</p>
        )}
      </CardContent>
    </Card>
  )
}
