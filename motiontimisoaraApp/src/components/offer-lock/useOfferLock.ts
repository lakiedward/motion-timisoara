import { useQuery } from '@tanstack/react-query'

const OFFERS = { course: 'cursul', activity: 'activitatea', camp: 'tabăra' }

export type OfferLock = ReturnType<typeof useOfferLock>

export function useOfferLock(
  kind: keyof typeof OFFERS,
  id: string | undefined,
  hasEnrollments: (id: string) => Promise<boolean>,
  ready = true,
) {
  const check = useQuery({
    queryKey: ['offer-lock', kind, id],
    queryFn: () => hasEnrollments(id as string),
    enabled: !!id && ready,
    staleTime: Infinity,
    gcTime: 0,
  })
  const locked = !!id && check.data !== false
  const unknown = locked && check.data === undefined
  const failed = unknown && (check.errorUpdateCount > 0 || check.isPaused)
  const reason = failed
    ? 'nu am putut verifica înscrierile.'
    : locked && !unknown && `${OFFERS[kind]} are înscrieri.`
  const note = (text: string) => (reason ? `${text}: ${reason}` : undefined)

  return {
    locked,
    failed,
    checking: check.isFetching,
    retry: () => void check.refetch(),
    sportNote: note('Sportul rămâne cel salvat'),
    locationNote: note('Locația rămâne cea salvată'),
    currencyNote: note('Moneda rămâne cea salvată'),
    priceNote: note('Prețul rămâne cel salvat'),
  }
}
