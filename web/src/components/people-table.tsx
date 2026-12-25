import { ArrowDown, ArrowUp } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import { Person } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Row } from '@/lib/api'
import { duration, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

/** note: подпись под именем, badge: метка справа от имени, muted: приглушить строку. */
export type PeopleRow = Row & { note?: ReactNode; badge?: ReactNode; muted?: boolean }

const COLUMNS = { count: 'Ответов', avg: 'Среднее', median: 'Медиана', min: 'Минимум', max: 'Максимум' }
type Key = keyof typeof COLUMNS
const KEYS = Object.keys(COLUMNS) as Key[]
const value = (row: Row, key: Key) => (key === 'count' ? row.count.toLocaleString('ru') : duration(row[key]))

/** Люди и их время ответа: на широком экране таблица, на узком карточки с теми же числами. */
export function PeopleTable({ rows, to, label, step = 10 }: { rows: PeopleRow[]; to: string; label: string; step?: number }) {
  const [shown, setShown] = useState(step)
  const [sort, setSort] = useState<{ key: Key; down: boolean } | null>(null)
  if (!rows.length) return <p className="px-4 py-6 text-center text-muted-foreground">За этот период ответов нет.</p>

  // У кого ответов нет, всегда внизу.
  const sorted = sort
    ? rows.toSorted((a, b) => Number(!a.count) - Number(!b.count) || ((a[sort.key] ?? 0) - (b[sort.key] ?? 0)) * (sort.down ? -1 : 1))
    : rows
  const visible = sorted.slice(0, shown)
  const Arrow = sort?.down ? ArrowDown : ArrowUp

  return (
    <div className="@container">
      <Table className="hidden @2xl:table">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">{label}</TableHead>
            {KEYS.map((key) => (
              <TableHead key={key} className="px-1 text-right last:pr-2" aria-sort={sort?.key === key ? (sort.down ? 'descending' : 'ascending') : undefined}>
                <Button
                  variant="ghost" size="sm" className={cn('px-2', sort?.key !== key && 'text-muted-foreground')}
                  onClick={() => setSort({ key, down: sort?.key === key ? !sort.down : true })}
                >
                  {sort?.key === key && <Arrow />}{COLUMNS[key]}
                </Button>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((r) => (
            <TableRow key={r.id} className={cn('relative', r.muted && 'text-muted-foreground')}>
              <TableCell className="w-full max-w-0 pl-4">
                <Link to={`${to}/${r.id}`} className="flex items-center gap-3 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring">
                  <Person className="flex-1" name={r.name} note={r.note} />
                  {r.badge}
                </Link>
              </TableCell>
              {KEYS.map((key) => (
                <TableCell key={key} className={cn('px-3 text-right whitespace-nowrap tabular-nums last:pr-4', key === 'avg' && 'font-medium')}>
                  {value(r, key)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="@2xl:hidden">
        {rows.length > 5 && (
          <label className="flex items-center justify-between gap-3 border-b px-4 py-2 text-muted-foreground">
            Сортировка
            <select
              className="h-10 rounded-lg border bg-card px-2 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={sort ? `${sort.key} ${sort.down}` : ''}
              onChange={(e) => {
                const [key, down] = e.target.value.split(' ')
                setSort(key ? { key: key as Key, down: down === 'true' } : null)
              }}
            >
              <option value="">Обычная</option>
              {KEYS.flatMap((key) => [true, false].map((down) => (
                <option key={`${key} ${down}`} value={`${key} ${down}`}>{COLUMNS[key]} {down ? '↓' : '↑'}</option>
              )))}
            </select>
          </label>
        )}
        <ul className="divide-y">
          {visible.map((r) => (
            <li key={r.id}>
              <Link
                to={`${to}/${r.id}`}
                className={cn('flex flex-col gap-2 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted', r.muted && 'text-muted-foreground')}
              >
                <span className="flex items-center justify-between gap-3">
                  <Person className="flex-1" name={r.name} note={r.note ?? plural(r.count, 'ответ', 'ответа', 'ответов')} />
                  {r.badge}
                </span>
                {r.count > 0 && (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm @sm:grid-cols-4">
                    {KEYS.filter((key) => key !== 'count').map((key) => (
                      <div key={key} className="flex justify-between gap-2 @sm:flex-col @sm:gap-0">
                        <dt className="text-xs leading-5 text-muted-foreground">{COLUMNS[key]}</dt>
                        <dd className={cn('whitespace-nowrap tabular-nums', key === 'avg' && 'font-medium')}>{value(r, key)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>

      {rows.length > shown && (
        <Button variant="ghost" className="h-11 w-full rounded-none border-t" onClick={() => setShown(shown + step)}>
          Показать ещё, осталось {rows.length - shown}
        </Button>
      )}
    </div>
  )
}
