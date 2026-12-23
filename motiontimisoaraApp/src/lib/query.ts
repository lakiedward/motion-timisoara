import { MutationCache, QueryClient } from '@tanstack/react-query'
import { isOffline, OFFLINE_ERROR } from './connection'

export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onMutate: (_variables, mutation) => {
      if (isOffline() && !mutation.meta?.offline) throw new Error(OFFLINE_ERROR)
    },
  }),
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
    mutations: { networkMode: 'always' },
  },
})
