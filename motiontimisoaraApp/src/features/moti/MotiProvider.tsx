import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { motiOfferEnabled, type OfferKind } from '@/api/moti-offer'
import { LeaveFormDialog } from '@/components/leave-form/LeaveFormDialog'
import { leaveGuardArmed } from '@/components/leave-form/leave-guard-registry'
import { useAuth } from '@/lib/auth-context'
import { isNative } from '@/lib/platform'
import { NATIVE_BUILD } from '@/lib/store-compliance'
import {
  visibleGuides,
  type MotiCategory,
  type MotiGuide,
  type MotiRole,
} from '../../../../supabase/functions/_shared/moti/catalog'
import { answerLocally, answerQuestion, type MotiContext } from './answer'
import { MotiStateContext, type MotiExchange, type MotiState } from './moti-context'
import { MotiPanel } from './MotiPanel'
import { screenForPath } from './screen'
import { offerPath } from './offer/offer-text'
import { useOfferChat } from './offer/useOfferChat'
import { useActingAs } from '@/features/own-club/use-acting-as'

const KEPT = 6
type Target = { path: string; state?: { motiOffer: string } }
let nextExchangeId = 1

function motiRole(role: string | undefined, clubAs: 'club' | undefined): MotiRole | null {
  if (clubAs) return 'CLUB'
  return role === 'COACH' || role === 'CLUB' ? role : null
}

export function MotiProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { clubAs } = useActingAs()
  const role = motiRole(user?.role, clubAs)
  const location = useLocation()
  const navigate = useNavigate()
  const owner = role && user ? user.id : null
  const [openFor, setOpenFor] = useState<string | null>(null)
  const [session, setSession] = useState<{ owner: string | null; list: MotiExchange[] }>({
    owner: null,
    list: [],
  })
  const [leaving, setLeaving] = useState<Target | null>(null)
  const [touchedVisit, setTouchedVisit] = useState<typeof location | null>(null)
  const touched = touchedVisit === location
  const open = owner !== null && openFor === owner
  const exchanges = useMemo(
    () => (owner !== null && session.owner === owner ? session.list : []),
    [owner, session],
  )
  const setOpen = useCallback((next: boolean) => setOpenFor(next ? owner : null), [owner])

  useEffect(() => {
    const visit = location
    const onInput = (event: Event) => {
      const target = event.target
      if (target instanceof Element && target.closest('[data-moti-panel]')) return
      setTouchedVisit(visit)
    }
    document.addEventListener('input', onInput, true)
    document.addEventListener('change', onInput, true)
    return () => {
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('change', onInput, true)
    }
  }, [location])

  const context = useMemo<MotiContext | null>(
    () =>
      role
        ? {
            role,
            platform: NATIVE_BUILD || isNative() ? 'native' : 'web',
            screen: screenForPath(location.pathname),
            ...(clubAs ? { as: clubAs } : {}),
          }
        : null,
    [role, clubAs, location.pathname],
  )

  const offerChat = useOfferChat(owner && role ? owner + ':' + role : null, context)
  const offer = motiOfferEnabled() && context?.platform === 'web' ? offerChat : null
  const record = useCallback(
    (question: string, answer: MotiExchange['answer']) => {
      if (offer && answer) {
        offer.show(question, answer)
        return 0
      }
      const id = nextExchangeId++
      setSession((current) => ({
        owner,
        list: [...(current.owner === owner ? current.list : []), { id, question, answer }].slice(
          -KEPT,
        ),
      }))
      return id
    },
    [owner, offer],
  )

  const ask = useCallback(
    (question: string) => {
      if (!context) return
      if (offer) {
        offer.send(question)
        return
      }
      const id = record(question, null)
      const answering = motiOfferEnabled() ? answerLocally : answerQuestion
      void answering(question, context).then((answer) =>
        setSession((current) => ({
          ...current,
          list: current.list.map((item) => (item.id === id ? { ...item, answer } : item)),
        })),
      )
    },
    [context, record, offer],
  )

  const pick = useCallback(
    (guide: MotiGuide) => {
      record(guide.title, { kind: 'guide', guide })
    },
    [record],
  )

  const browse = useCallback(
    (category: MotiCategory) => {
      if (!context) return
      const guides = visibleGuides(context.role, context.platform).filter(
        (guide) => guide.category === category,
      )
      record(
        category,
        guides.length > 0 ? { kind: 'choices', guides, reason: 'category' } : { kind: 'none' },
      )
    },
    [context, record],
  )

  const visit = useCallback(
    (target: Target) => {
      setOpen(false)
      if (target.path === location.pathname) return
      if (touched && !leaveGuardArmed()) {
        setLeaving(target)
        return
      }
      navigate(target.path, { state: target.state })
    },
    [location.pathname, navigate, setOpen, touched],
  )

  const visitPath = useCallback(
    (path: string) => {
      if (/^\/(club|coach)\//.test(path)) visit({ path })
    },
    [visit],
  )
  const go = useCallback((guide: MotiGuide) => visit({ path: guide.destination.path }), [visit])

  const openForm = useCallback(
    (kind: OfferKind) => {
      if (!role) return
      const path = offerPath(kind, role)
      const at = path === location.pathname ? location.key : undefined
      visit({ path, state: { motiOffer: offerChat.deliver(kind, path, at) } })
    },
    [location.key, location.pathname, offerChat, role, visit],
  )

  const state = useMemo<MotiState | null>(
    () =>
      context
        ? { open, setOpen, context, exchanges, ask, pick, browse, go, visitPath, offer, openForm }
        : null,
    [context, open, setOpen, exchanges, ask, pick, browse, go, visitPath, offer, openForm],
  )

  return (
    <MotiStateContext.Provider value={state}>
      {children}
      {state ? <MotiPanel key={owner + ':' + role} /> : null}
      <LeaveFormDialog
        open={leaving !== null}
        onOpenChange={(next) => {
          if (!next) setLeaving(null)
        }}
        onLeave={() => {
          const target = leaving
          setLeaving(null)
          if (target) navigate(target.path, { state: target.state })
        }}
      />
    </MotiStateContext.Provider>
  )
}
