import { queryClient } from './query'

export function forgetAccountData() {
  const watching = queryClient
    .getQueryCache()
    .getAll()
    .flatMap((query) => query.observers)
  queryClient.clear()
  return () => {
    for (const observer of watching)
      if (observer.hasListeners()) observer.setOptions(observer.options)
  }
}
