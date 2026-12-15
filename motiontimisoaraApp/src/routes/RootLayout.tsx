import { Outlet } from 'react-router-dom'

import { Toaster } from '@/components/ui/sonner'
import { NativeOAuthListener } from '@/features/auth/native/NativeOAuthListener'
import { PushListener } from '@/features/notifications/PushListener'
import { NativePaymentListener } from '@/features/account/checkout/NativePaymentListener'
import { NativeAppShell } from '@/layout/native/NativeAppShell'
import { ScrollToTop } from '@/layout/ScrollToTop'
import { usesNativeNavigation } from '@/layout/native/native-runtime'
import { useAuth } from '@/lib/auth-context'
import { useRouteTitle } from '@/lib/page-title'
import { MotiProvider } from '@/features/moti/MotiProvider'
import { useActingAs } from '@/features/own-club/use-acting-as'

export default function RootLayout() {
  const { user } = useAuth()
  const { view } = useActingAs()
  const navRole = user?.role === 'COACH' && view === 'club' ? 'CLUB' : (user?.role ?? null)
  useRouteTitle()
  return (
    <MotiProvider>
      <NativeOAuthListener />
      <PushListener />
      <NativePaymentListener />
      {usesNativeNavigation() ? (
        <NativeAppShell role={navRole}>
          <Outlet />
        </NativeAppShell>
      ) : (
        <>
          <ScrollToTop />
          <Outlet />
        </>
      )}
      <Toaster richColors position="top-center" />
    </MotiProvider>
  )
}
