import { FileUp, MessagesSquare } from 'lucide-react'
import { type DragEvent, useRef, useState } from 'react'
import { Empty, Loaded, Page } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { type Chat, api } from '@/lib/api'
import { useSession } from '@/lib/context'
import { date, plural } from '@/lib/format'
import { useApi, useSave } from '@/lib/queries'
import { cn } from '@/lib/utils'

function Import() {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const upload = useSave(
    (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return api<{ title: string; total: number; added: number }>('POST', 'import', form)
    },
    (r) => `«${r.title}»: новых сообщений ${r.added} из ${r.total}`,
  )
  const take = (file?: File) => file && upload.mutate(file)

  function drop(e: DragEvent) {
    e.preventDefault()
    setOver(false)
    take(e.dataTransfer.files[0])
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Импорт прошлой переписки</CardTitle>
        <CardDescription>Telegram не показывает ботам сообщения, отправленные до их добавления в чат</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 marker:text-muted-foreground">
          <li>Откройте чат в Telegram Desktop</li>
          <li>Меню ⋮ → «Экспорт истории чата»</li>
          <li>Снимите галочки с медиа, формат <b>JSON</b></li>
          <li>Загрузите сюда <code>result.json</code> или zip с ним, до 100 МБ</li>
        </ol>
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
          className={cn('flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center', over && 'border-ring bg-muted')}
        >
          <FileUp className="size-6 text-muted-foreground" aria-hidden />
          <Button className="max-md:h-10" disabled={upload.isPending} onClick={() => input.current?.click()}>
            {upload.isPending ? 'Загружаем…' : 'Выбрать файл'}
          </Button>
          <p className="text-xs text-muted-foreground">Повторная загрузка безопасна: дубли не появятся</p>
          <input
            ref={input} type="file" accept=".json,.zip" hidden aria-label="Файл экспорта"
            onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

export function ChatsPage() {
  const { timezone } = useSession()
  const query = useApi<Chat[]>('chats', 60_000)
  return (
    <Page title="Чаты">
      <Loaded query={query}>
        {(chats) => !chats.length ? (
          <Empty icon={MessagesSquare} title="Чатов пока нет" text="Добавьте бота в группу с клиентами. Если его добавит не админ, бот сам выйдет." />
        ) : (
          <Card className="gap-0 divide-y py-0">
            {chats.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{c.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.first && c.last ? `с ${date(c.first, timezone)} по ${date(c.last, timezone)}` : 'Сообщений ещё не было'}
                  </span>
                </span>
                <span className="text-right whitespace-nowrap text-muted-foreground tabular-nums">{plural(c.messages, 'сообщение', 'сообщения', 'сообщений')}</span>
              </div>
            ))}
          </Card>
        )}
      </Loaded>
      <Import />
    </Page>
  )
}
