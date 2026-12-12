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

export default function RootLayout() {
  const { user } = useAuth()
  useRouteTitle()
  return (
    <MotiProvider>
      <NativeOAuthListener />
      <PushListener />
      <NativePaymentListener />
      {usesNativeNavigation() ? (
        <NativeAppShell role={user?.role ?? null}>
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
