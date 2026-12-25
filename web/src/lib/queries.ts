import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'

export const useApi = <T,>(path: string, refetchInterval?: number) =>
  useQuery({
    queryKey: [path],
    queryFn: () => api<T>('GET', path),
    placeholderData: keepPreviousData,
    refetchInterval,
  })

/** Изменение на сервере: любая правка пересчитывает статистику, поэтому обновляем всё. */
export function useSave<V, R = void>(run: (value: V) => Promise<R>, success: string | ((result: R) => string)) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: async (result) => {
      toast.success(typeof success === 'string' ? success : success(result))
      await client.invalidateQueries()
    },
    onError: (error) => toast.error(error.message),
  })
}
