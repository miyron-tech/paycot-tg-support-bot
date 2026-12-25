import { EyeOff, Search, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Charts, Loaded, Page, PeriodTabs, Person, StatCards } from '@/components/common'
import { PeopleTable } from '@/components/people-table'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { type Clients, type Details, type Person as PersonData, api } from '@/lib/api'
import { usePeriod } from '@/lib/context'
import { useApi, useSave } from '@/lib/queries'

export function ClientsPage() {
  const [period] = usePeriod()
  const [search, setSearch] = useState('')
  const query = useApi<Clients>(`clients?period=${period}`, 60_000)
  const unhide = useSave((id: number) => api('PATCH', `clients/${id}`, { ignored: false }), 'Клиент возвращён в статистику')
  const text = search.trim().toLowerCase()

  return (
    <Page title="Клиенты" actions={<PeriodTabs />}>
      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Имя или Telegram ID" aria-label="Поиск клиента" className="h-10 bg-card pl-9" />
      </div>
      <Loaded query={query}>
        {({ items, hidden }) => {
          const found = items.filter((c) => c.name.toLowerCase().includes(text) || String(c.id).includes(text))
          return (
            <>
              <Card className="overflow-hidden py-0">
                {text && !found.length
                  ? <p className="px-4 py-6 text-center text-muted-foreground">Никого не нашли за этот период.</p>
                  : <PeopleTable rows={found} to="/clients" label="Клиент" step={50} />}
              </Card>
              {hidden.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Скрытые</CardTitle>
                    <CardDescription>Коллеги и другие люди, которых не нужно считать клиентами</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {hidden.map((u) => (
                      <div key={u.id} className="flex items-center justify-between gap-3">
                        <Person name={u.name} note={`ID ${u.id}`} />
                        <Button variant="outline" disabled={unhide.isPending} onClick={() => unhide.mutate(u.id)}><Undo2 /> Вернуть</Button>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </>
          )
        }}
      </Loaded>
    </Page>
  )
}

export function ClientPage() {
  const id = Number(useParams().id)
  const [period] = usePeriod()
  const navigate = useNavigate()
  const query = useApi<Details & PersonData>(`clients/${id}?period=${period}`, 60_000)
  const hide = useSave(async () => {
    await api('PATCH', `clients/${id}`, { ignored: true })
    await navigate('/clients')
  }, 'Скрыт из статистики. Вернуть можно внизу списка клиентов')

  return (
    <Page title={query.data?.name ?? 'Клиент'} back="/clients" actions={<PeriodTabs />}>
      <Loaded query={query}>
        {({ stats, series, hours, rows, username }) => (
          <>
            <StatCards stats={stats} />
            <Charts series={series} hours={hours} />
            <Card className="pb-0">
              <CardHeader>
                <CardTitle>Кто отвечал</CardTitle>
                <CardDescription>От самых долгих ответов</CardDescription>
              </CardHeader>
              <CardContent className="px-0"><PeopleTable rows={rows} to="/employees" label="Сотрудник" /></CardContent>
            </Card>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
              <span>{username ? `@${username}, ` : ''}ID {id}</span>
              <Button variant="outline" className="max-md:h-10" disabled={hide.isPending} onClick={() => hide.mutate(undefined)}><EyeOff /> Это не клиент</Button>
            </div>
          </>
        )}
      </Loaded>
    </Page>
  )
}
