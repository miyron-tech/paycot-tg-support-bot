import { useQuery } from '@tanstack/react-query'
import { ChevronDown, CircleCheck, CircleDashed, CircleX, Import, type LucideIcon, RefreshCw, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { type Chat, type ChatStatus, api, botInfo } from '@/lib/api'
import { useSession } from '@/lib/context'
import { date, dateTime, plural } from '@/lib/format'
import { useSave } from '@/lib/queries'
import { cn } from '@/lib/utils'

const STATUS: Record<ChatStatus, { label: string; icon: LucideIcon; color: string }> = {
  lost: { label: 'Бота удалили', icon: CircleX, color: 'text-destructive' },
  blind: { label: 'Не видит сообщения', icon: TriangleAlert, color: 'text-chart-4' },
  ok: { label: 'Читает', icon: CircleCheck, color: 'text-good' },
  unknown: { label: 'Проверяется', icon: CircleDashed, color: 'text-muted-foreground' },
  absent: { label: 'Только импорт', icon: Import, color: 'text-muted-foreground' },
}
const ORDER = Object.keys(STATUS) as ChatStatus[]

function Steps({ title, children }: { title: string; children: ReactNode }) {
  return <div className="flex flex-col gap-1"><p className="font-medium">{title}</p>{children}</div>
}
const List = ({ children }: { children: ReactNode }) => <ol className="flex list-decimal flex-col gap-1 pl-5 marker:text-muted-foreground">{children}</ol>

/** Те же шаги бот присылает админам в Telegram. */
function Help({ status, bot }: { status: ChatStatus; bot: string }) {
  if (status === 'blind') {
    return (
      <>
        <Steps title="Проще всего"><p>Назначьте {bot} администратором чата. Особые права ему не нужны.</p></Steps>
        <Steps title="Или сразу для всех новых чатов">
          <List>
            <li>Откройте @BotFather, команда <code>/setprivacy</code></li>
            <li>Выберите {bot} и нажмите Disable</li>
            <li>Удалите бота из чата и добавьте снова, иначе настройка не подействует</li>
          </List>
        </Steps>
        <p>Пропущенные сообщения можно вернуть импортом внизу страницы.</p>
      </>
    )
  }
  return (
    <>
      {status === 'lost' && <Steps title="Если чат закрыт"><p>Ничего делать не нужно, статистика сохранена.</p></Steps>}
      <Steps title={status === 'lost' ? 'Если удалили по ошибке' : 'Чтобы считать и новые сообщения'}>
        <List>
          <li>Добавьте {bot} в чат. Это должен сделать админ бота, иначе бот сам выйдет</li>
          <li>Если не добавляется, уберите его из удалённых пользователей в настройках чата</li>
          <li>Пропущенные сообщения верните импортом внизу страницы</li>
        </List>
      </Steps>
    </>
  )
}

function Item({ chat: c, bot }: { chat: Chat; bot: string }) {
  const { timezone } = useSession()
  const { label, icon: Icon, color } = STATUS[c.status]
  const helpful = c.status !== 'ok' && c.status !== 'unknown'
  const row = (
    <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{c.title}</span>
        <span className="text-xs text-muted-foreground">
          {c.last ? <>{plural(c.messages, 'сообщение', 'сообщения', 'сообщений')}, последнее {date(c.last, timezone)}</> : 'Сообщений ещё не было'}
        </span>
      </span>
      <span className="flex items-center gap-1.5 sm:text-right">
        <Icon className={cn('size-4 shrink-0', color)} aria-hidden />
        <span className="flex flex-col">
          {label}
          {c.statusAt && <span className="text-xs whitespace-nowrap text-muted-foreground max-sm:hidden">с {dateTime(c.statusAt, timezone)}</span>}
        </span>
      </span>
    </span>
  )
  if (!helpful) return <li className="flex items-center gap-3 px-4 py-3 pr-11">{row}</li>
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted [&::-webkit-details-marker]:hidden">
          {row}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-label="Что делать" />
        </summary>
        <div className="flex flex-col gap-3 border-t bg-muted/40 px-4 py-3">
          <Help status={c.status} bot={bot} />
        </div>
      </details>
    </li>
  )
}

export function ChatList({ chats }: { chats: Chat[] }) {
  const username = useQuery({ queryKey: ['bot'], queryFn: botInfo }).data?.bot
  const check = useSave(() => api('POST', 'chats/check'), 'Состояние чатов проверено')
  const broken = chats.filter((c) => c.status === 'lost' || c.status === 'blind').length
  const sorted = chats.toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="border-b pb-4">
        <CardTitle>{broken ? `Нет доступа: ${plural(broken, 'чат', 'чата', 'чатов')} из ${chats.length}` : 'Подключённые чаты'}</CardTitle>
        <CardDescription>
          {broken ? 'Нажмите на чат, чтобы увидеть, что делать' : 'Если бот потеряет доступ, админы получат сообщение в Telegram'}
        </CardDescription>
        <CardAction>
          <Button variant="outline" className="max-md:h-10" disabled={check.isPending} onClick={() => check.mutate(undefined)}>
            <RefreshCw className={cn(check.isPending && 'animate-spin')} /> Проверить
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0">
        <ul className="divide-y">{sorted.map((c) => <Item key={c.id} chat={c} bot={username ? `@${username}` : 'бота'} />)}</ul>
      </CardContent>
    </Card>
  )
}
