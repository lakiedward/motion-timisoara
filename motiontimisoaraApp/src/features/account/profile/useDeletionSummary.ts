import { useQuery } from '@tanstack/react-query'

import { getMyEnrollments } from '@/api/account'
import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  getCampCancellations,
} from '@/api/payments/camp-cancellations'

export function useDeletionSummary(userId: string, enabled: boolean) {
  const enrollments = useQuery({
    queryKey: ['enrollments', userId],
    queryFn: getMyEnrollments,
    enabled,
  })
  const cancelledDeposit = (enrollments.data ?? []).some(
    (row) => row.status === 'CANCELLED' && row.payments?.some((p) => (p.deposit_amount ?? 0) > 0),
  )
  const cancellations = useQuery({
    queryKey: CAMP_CANCELLATIONS_QUERY_KEY,
    queryFn: getCampCancellations,
    enabled: enabled && cancelledDeposit,
    retry: false,
  })
  return {
    loading: enrollments.isLoading || cancellations.isLoading,
    checkFailed: enrollments.isError || cancellations.isError,
    retry: () => {
      if (enrollments.isError) void enrollments.refetch()
      if (cancellations.isError) void cancellations.refetch()
    },
    moneyToRecover: (cancellations.data ?? []).some((row) => row.owed > 0 || row.undecided > 0),
    activeCount: (enrollments.data ?? []).filter((row) => row.status === 'ACTIVE').length,
  }
}
