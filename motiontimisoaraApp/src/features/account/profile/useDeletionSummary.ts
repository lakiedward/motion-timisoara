import { useQuery } from '@tanstack/react-query'

import { getMyEnrollments } from '@/api/account'
import { collectedAmount, depositPayment } from '@/features/camps/cancellations/cancellation-status'
import { bucharestDate } from '@/lib/course-packages/package-days'
import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  getCampCancellations,
} from '@/api/payments/camp-cancellations'

export function useDeletionSummary(userId: string, enabled: boolean) {
  const enrollments = useQuery({
    queryKey: ['enrollments', userId],
    queryFn: getMyEnrollments,
    enabled,
    networkMode: 'always',
  })
  const cancelledDeposit = (enrollments.data ?? []).some(
    (row) => row.status === 'CANCELLED' && row.payments?.some((p) => (p.deposit_amount ?? 0) > 0),
  )
  const cancellations = useQuery({
    queryKey: CAMP_CANCELLATIONS_QUERY_KEY,
    queryFn: getCampCancellations,
    enabled: enabled && cancelledDeposit,
    retry: false,
    networkMode: 'always',
  })
  const paidActiveDeposit = (enrollments.data ?? []).some((row) => {
    if (!['ACTIVE', 'PENDING'].includes(row.status)) return false
    const payment = depositPayment(row)
    const ended = row.offer?.schedule?.type === 'period' && row.offer.schedule.end < bucharestDate()
    return !ended && !!payment && collectedAmount(payment) > 0
  })
  return {
    paidActiveDeposit,
    loading: enrollments.isPending || (cancelledDeposit && cancellations.isPending),
    checkFailed: enrollments.isError || cancellations.isError,
    retry: () => {
      if (enrollments.isError) void enrollments.refetch()
      if (cancellations.isError) void cancellations.refetch()
    },
    moneyToRecover: (cancellations.data ?? []).some((row) => row.owed > 0 || row.undecided > 0),
    activeCount: (enrollments.data ?? []).filter((row) => row.status === 'ACTIVE').length,
  }
}
