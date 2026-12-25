import { Clock, LayoutDashboard, LogOut, MessagesSquare, Monitor, Moon, Sun, UserRound, UsersRound, Hourglass } from 'lucide-react'
import { useTheme } from 'next-themes'
import { NavLink, Outlet } from 'react-router-dom'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Waiting } from '@/lib/api'
import { useSession } from '@/lib/context'
import { initials } from '@/lib/format'
import { useApi } from '@/lib/queries'
import { cn } from '@/lib/utils'

const NAV = [
  { to: '/', label: 'Обзор', icon: LayoutDashboard },
  { to: '/waiting', label: 'Ждут', icon: Hourglass },
  { to: '/employees', label: 'Команда', icon: UsersRound },
  { to: '/clients', label: 'Клиенты', icon: UserRound },
  { to: '/chats', label: 'Чаты', icon: MessagesSquare },
]

function UserMenu({ onLogout, wide }: { onLogout: () => void; wide?: boolean }) {
  const { user } = useSession()
  const { theme, setTheme } = useTheme()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={cn('h-10', wide ? 'w-full justify-start' : 'px-1')} aria-label={`Меню: ${user.name}`}>
          <Avatar className="size-7"><AvatarFallback>{initials(user.name)}</AvatarFallback></Avatar>
          {wide && <span className="truncate">{user.name}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="truncate">{user.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="system"><Monitor /> Как в системе</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light"><Sun /> Светлая тема</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon /> Тёмная тема</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onLogout}><LogOut /> Выйти</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const Brand = () => (
  <span className="flex items-center gap-2 font-semibold">
    <span className="grid size-7 place-items-center rounded-lg bg-chart-1 text-white"><Clock className="size-4" aria-hidden /></span>
    SLA поддержки
  </span>
)

export function Layout({ onLogout }: { onLogout: () => void }) {
  const waiting = useApi<Waiting>('waiting', 30_000).data?.items.length ?? 0
  const badge = waiting > 99 ? '99+' : waiting

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r bg-sidebar p-4 md:flex">
        <div className="px-2 pt-1"><Brand /></div>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Разделы">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to} to={to} end={to === '/'}
              className={({ isActive }) => cn(
                'flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                isActive && 'bg-sidebar-accent text-foreground',
              )}
            >
              <Icon className="size-4" aria-hidden /> {label === 'Ждут' ? 'Ждут ответа' : label}
              {to === '/waiting' && waiting > 0 && <span className="ml-auto text-xs tabular-nums">{badge}</span>}
            </NavLink>
          ))}
        </nav>
        <UserMenu onLogout={onLogout} wide />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background px-4 md:hidden">
          <Brand />
          <UserMenu onLogout={onLogout} />
        </header>
        <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0"><Outlet /></main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Разделы">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to} to={to} end={to === '/'}
            className={({ isActive }) => cn(
              'flex h-16 flex-col items-center justify-center gap-1 text-xs text-muted-foreground outline-none focus-visible:bg-muted',
              isActive && 'font-medium text-foreground',
            )}
          >
            <span className="relative">
              <Icon className="size-5" aria-hidden />
              {to === '/waiting' && waiting > 0 && (
                <span className="absolute -top-1.5 left-3 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-primary-foreground tabular-nums">{badge}</span>
              )}
            </span>
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
