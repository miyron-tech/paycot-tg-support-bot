import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'
import { useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { toast } from 'sonner'
import { Layout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ApiError, type Session, logout, refresh, setExpiredHandler } from '@/lib/api'
import { PeriodProvider, SessionContext } from '@/lib/context'
import { ChatsPage } from '@/pages/chats'
import { ClientPage, ClientsPage } from '@/pages/clients'
import { EmployeePage } from '@/pages/employee'
import { EmployeesPage } from '@/pages/employees'
import { LoginPage } from '@/pages/login'
import { OverviewPage } from '@/pages/overview'
import { WaitingPage } from '@/pages/waiting'

const client = new QueryClient({
  defaultOptions: { queries: { retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
})

type State = { is: 'loading' } | { is: 'out' } | { is: 'offline'; message: string } | { is: 'in'; session: Session }

function Main() {
  const [state, setState] = useState<State>({ is: 'loading' })

  const leave = useCallback(() => {
    client.clear()
    setState({ is: 'out' })
  }, [])

  const restore = useCallback(() => {
    refresh().then(
      (session) => setState({ is: 'in', session }),
      (e: ApiError) => setState(e.status === 401 ? { is: 'out' } : { is: 'offline', message: e.message }),
    )
  }, [])

  useEffect(() => {
    setExpiredHandler(leave)
    restore()
  }, [leave, restore])

  if (state.is === 'loading') return null
  if (state.is === 'offline') {
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-4 text-center">
        <p>{state.message}</p>
        <Button onClick={restore}>Повторить</Button>
      </main>
    )
  }
  if (state.is === 'out') return <LoginPage onLogin={(session) => setState({ is: 'in', session })} />

  // Cookie сессии может удалить только сервер, поэтому без ответа выход не считаем состоявшимся.
  const exit = () => logout().then(leave, (e: Error) => toast.error(e.message))
  return (
    <SessionContext value={state.session}>
      <PeriodProvider>
        <Routes>
          <Route element={<Layout onLogout={exit} />}>
            <Route index element={<OverviewPage />} />
            <Route path="waiting" element={<WaitingPage />} />
            <Route path="employees" element={<EmployeesPage />} />
            <Route path="employees/:id" element={<EmployeePage />} />
            <Route path="clients" element={<ClientsPage />} />
            <Route path="clients/:id" element={<ClientPage />} />
            <Route path="chats" element={<ChatsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </PeriodProvider>
    </SessionContext>
  )
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <BrowserRouter><Main /></BrowserRouter>
        </TooltipProvider>
        <Toaster position="top-center" />
      </QueryClientProvider>
    </ThemeProvider>
  )
}
