import { useQuery } from '@tanstack/react-query'
import type { AppUser } from '@/api/auth'
import { getUnreadCount } from '@/api/notifications/inbox'

export type Recipient = Pick<AppUser, 'id' | 'role'>
export const inboxKey = ({ id, role }: Recipient) => ['notification-inbox', id, role] as const
export const inboxPath = '/account/notifications'

export function useUnreadCount(user: Recipient) {
  return useQuery({
    queryKey: [...inboxKey(user), 'count'],
    queryFn: getUnreadCount,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
    retry: false,
  })
}
