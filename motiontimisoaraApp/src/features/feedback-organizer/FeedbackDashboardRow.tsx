import { MessageSquareText } from 'lucide-react'

import { DashboardRow } from '@/components/dashboard/DashboardGroups'
import { newAnswersLabel, useFeedbackSummary } from './use-feedback-summary'

export default function FeedbackDashboardRow({ to, testId }: { to: string; testId: string }) {
  const summary = useFeedbackSummary()
  const offers = summary.data?.length ?? 0
  const hint = summary.isError
    ? 'Nu am putut încărca părerile'
    : summary.newCount > 0
      ? `${newAnswersLabel(summary.newCount)} de la părinți`
      : offers > 0
        ? 'Nicio părere nouă'
        : 'Părerile părinților despre tabere și cursuri'
  return (
    <DashboardRow
      to={to}
      testId={testId}
      icon={MessageSquareText}
      label="Păreri"
      hint={hint}
      loading={summary.isPending}
      value={summary.newCount > 0 ? summary.newCount : undefined}
      valueClassName="text-primary"
      ariaLabel={summary.newCount > 0 ? `Păreri, ${newAnswersLabel(summary.newCount)}` : undefined}
    />
  )
}
