import { CircleCheck, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Empty, Loaded, Page, Person } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { Waiting } from '@/lib/api'
import { useSession } from '@/lib/context'
import { dateTime, duration } from '@/lib/format'
import { useApi } from '@/lib/queries'

export function WaitingPage() {
  const { timezone } = useSession()
  const query = useApi<Waiting>('waiting', 30_000)
  return (
    <Page title="Ждут ответа">
      <Loaded query={query}>
        {({ items, onShift }) => !items.length ? (
          <Empty icon={CircleCheck} title="Все клиенты получили ответ" text="Новые вопросы появятся здесь сами." />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Сверху те, кто написал раньше. Время без окон между сменами{onShift ? '.' : ', сейчас отсчёт стоит: никого нет на смене.'}
            </p>
            <Card className="gap-0 divide-y py-0">
              {items.map((p) => (
                <div key={`${p.chat}${p.clientId}`} className="flex items-center gap-3 px-4 py-3">
                  <Link to={`/clients/${p.clientId}`} className="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Person name={p.client} note={p.chat} />
                  </Link>
                  <span className="flex flex-col text-right whitespace-nowrap tabular-nums">
                    <span className="font-medium">{p.seconds || onShift ? duration(p.seconds) : 'ждёт смены'}</span>
                    <span className="text-xs text-muted-foreground">{dateTime(p.asked, timezone)}</span>
                  </span>
                  {p.link && (
                    <Button variant="outline" size="icon" asChild className="max-md:size-10">
                      <a href={p.link} target="_blank" rel="noreferrer" aria-label={`Открыть сообщение в Telegram: ${p.client}`}><ExternalLink /></a>
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          </>
        )}
      </Loaded>
    </Page>
  )
}
