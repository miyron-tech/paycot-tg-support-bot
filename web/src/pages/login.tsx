import { useQuery } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import { type FormEvent, Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { type Session, botInfo, login } from '@/lib/api'

const Grainient = lazy(() => import('@/components/grainient'))
const PALETTES = [
  ['#0b1026', '#14235e', '#2563eb', '#38bdf8', '#e0f2fe'],
  ['#120b26', '#3b1270', '#7c3aed', '#e879f9', '#fae8ff'],
  ['#1a0713', '#5b0f3a', '#db2777', '#fb7185', '#ffe4e6'],
  ['#120f17', '#2a0f0a', '#9a3412', '#f97316', '#fed7aa'],
  ['#04171a', '#0b4a4a', '#0d9488', '#5eead4', '#ecfeff'],
]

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
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#0b1026] p-4">
      <div className="absolute inset-0 -z-10" aria-hidden>
        <Suspense><Grainient palettes={PALETTES} speed={1.6} /></Suspense>
      </div>
      {/* Стекло: заливка 20%, а фон под карточкой размыт и притемнён, чтобы текст читался на любом цвете. */}
      <Card className="w-full max-w-sm rounded-3xl bg-black/20 bg-linear-to-br from-white/15 to-transparent to-60% py-6 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_24px_64px_rgb(0_0_0/0.35)] ring-white/20 backdrop-blur-2xl backdrop-brightness-40 backdrop-saturate-150 [--card-spacing:--spacing(6)]">
        <CardHeader>
          <span className="mb-2 grid size-10 place-items-center rounded-xl bg-chart-1 text-white"><Clock className="size-5" aria-hidden /></span>
          <CardTitle className="text-xl"><h1>SLA поддержки</h1></CardTitle>
          <CardDescription className="text-white/85">
            Отправьте боту{' '}
            {bot ? <a className="font-medium text-white underline underline-offset-4" href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">@{bot}</a> : 'в личку'}{' '}
            команду <code className="rounded bg-white/15 px-1 py-0.5 text-white">/login</code>, он пришлёт код. Войти могут только админы.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Label htmlFor="code">Код из бота</Label>
            <Input
              id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCD-2345" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={12} autoFocus required
              aria-invalid={Boolean(error)} aria-describedby={error ? 'code-error' : undefined}
              className="h-11 border-white/25 bg-white/10 text-center font-mono text-lg tracking-widest text-white placeholder:text-white/60 focus-visible:border-white/60 focus-visible:ring-white/25 md:text-lg dark:bg-white/10"
            />
            {error && <p id="code-error" role="alert" className="text-sm font-medium text-red-200">{error}</p>}
            <Button type="submit" className="h-11 bg-white/90 text-black hover:bg-white focus-visible:ring-white/50" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
