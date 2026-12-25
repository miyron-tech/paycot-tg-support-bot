import { type ReactNode, createContext, useContext, useState } from 'react'
import type { Period, Session } from './api'

export const SessionContext = createContext<Session | null>(null)
export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('Нет сессии')
  return session
}

const PeriodContext = createContext<[Period, (p: Period) => void]>(['w', () => {}])
export function PeriodProvider({ children }: { children: ReactNode }) {
  return <PeriodContext value={useState<Period>('w')}>{children}</PeriodContext>
}
export const usePeriod = () => useContext(PeriodContext)
