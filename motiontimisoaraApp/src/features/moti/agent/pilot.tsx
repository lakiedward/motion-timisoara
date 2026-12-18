import '@/index.css'
import { createRoot } from 'react-dom/client'
import { isNative } from '@/lib/platform'
import { NATIVE_BUILD } from '@/lib/store-compliance'
import { Pilot } from './PilotProfile'

if (
  import.meta.env.DEV &&
  import.meta.env.VITE_MOTI_AGENT_PILOT === '1' &&
  !NATIVE_BUILD &&
  !isNative()
)
  createRoot(document.getElementById('root')!).render(<Pilot />)
