import { useQuery } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { type Session, botInfo, login } from '@/lib/api'

export function LoginPage({ onLogin }: { onLogin: (session: Session) => void }) {
  const bot = useQuery({ queryKey: ['bot'], queryFn: botInfo }).data?.bot
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tried = useRef(false)

  async function enter(value: string) {
    setBusy(true)
    setError('')
    try {
      onLogin(await login(value))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  // Кнопка в боте открывает /login#КОД: входим сразу и убираем код из адреса и истории.
  useEffect(() => {
    const fromLink = location.hash.slice(1)
    if (!fromLink || tried.current) return
    tried.current = true
    void navigate('/', { replace: true })
    void enter(fromLink)
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    void enter(code)
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm py-6 [--card-spacing:--spacing(6)]">
        <CardHeader>
          <span className="mb-2 grid size-10 place-items-center rounded-xl bg-chart-1 text-white"><Clock className="size-5" aria-hidden /></span>
          <CardTitle className="text-xl"><h1>SLA поддержки</h1></CardTitle>
          <CardDescription>
            Отправьте боту{' '}
            {bot ? <a className="font-medium text-foreground underline underline-offset-4" href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">@{bot}</a> : 'в личку'}{' '}
            команду <code className="rounded bg-muted px-1 py-0.5 text-foreground">/login</code>, он пришлёт код. Войти могут только админы.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Label htmlFor="code">Код из бота</Label>
            <Input
              id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCD-2345" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={12} autoFocus required
              aria-invalid={Boolean(error)} aria-describedby={error ? 'code-error' : undefined}
              className="h-11 text-center font-mono text-lg tracking-widest md:text-lg"
            />
            {error && <p id="code-error" role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="h-11" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
