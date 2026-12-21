import { useCallback, useMemo, useState } from 'react'

import { askMotiOffer, type OfferDraft, type OfferKind, type OfferReply } from '@/api/moti-offer'
import { looksSensitive } from '../../../../../supabase/functions/_shared/moti/privacy'

export interface OfferTurn {
  id: number
  message: string
  reply: OfferReply | null
}

export interface OfferDelivery {
  id: string
  path: string
  at?: string
  draft: OfferDraft
  messages: string[]
  source?: OfferDraft
  used?: boolean
}

interface Session {
  key: string | null
  active: boolean
  turns: OfferTurn[]
  draft?: OfferDraft
  delivery?: OfferDelivery
}

export interface OfferChatState extends Omit<Session, 'key'> {
  pending: boolean
  setActive: (active: boolean) => void
  send: (message: string) => void
  deliver: (kind: OfferKind, path: string, at?: string) => string
  consume: (id: string) => void
  finish: (id: string) => void
  restart: () => void
}

const emptySession = (key: string | null): Session => ({ key, active: false, turns: [] })
let nextTurnId = 1

function currentMessages(turns: OfferTurn[]) {
  const start = turns.map((turn) => turn.reply?.status).lastIndexOf('cancelled') + 1
  return turns
    .slice(start)
    .filter((turn) => turn.reply?.status !== 'stopped')
    .map((turn) => turn.message)
}

function nextDraft(reply: OfferReply, draft: OfferDraft | undefined) {
  if (reply.status === 'cancelled') return undefined
  if (reply.status === 'unavailable') return draft
  if (reply.status === 'stopped') return reply.draft ?? draft
  return reply.draft
}

export function useOfferChat(key: string | null, as: 'club' | undefined): OfferChatState {
  const [stored, setSession] = useState<Session>(() => emptySession(key))
  if (stored.key !== key) setSession(emptySession(key))
  const { active, turns, draft, delivery } = stored.key === key ? stored : emptySession(key)
  const pending = turns.some((turn) => turn.reply === null)

  const setActive = useCallback(
    (next: boolean) => setSession((current) => ({ ...current, active: next })),
    [],
  )

  const send = useCallback(
    (message: string) => {
      if (pending) return
      const id = nextTurnId++
      setSession((current) => ({
        ...current,
        turns: [...current.turns, { id, message, reply: null }],
      }))
      const answer: Promise<OfferReply> = looksSensitive(message)
        ? Promise.resolve({ status: 'stopped' })
        : askMotiOffer(message, draft, as)
      void answer.then((reply) =>
        setSession((current) =>
          current.turns.some((turn) => turn.id === id)
            ? {
                ...current,
                draft: nextDraft(reply, current.draft),
                turns: current.turns.map((turn) => (turn.id === id ? { ...turn, reply } : turn)),
              }
            : current,
        ),
      )
    },
    [as, draft, pending],
  )

  const deliver = useCallback(
    (kind: OfferKind, path: string, at?: string) => {
      const next: OfferDelivery = {
        id: crypto.randomUUID(),
        path,
        at,
        draft: { ...draft, kind },
        messages: currentMessages(turns),
        source: draft,
      }
      setSession((current) => ({ ...current, delivery: next }))
      return next.id
    },
    [draft, turns],
  )

  const consume = useCallback(
    (id: string) =>
      setSession((current) =>
        current.delivery?.id === id
          ? { ...current, delivery: { ...current.delivery, used: true } }
          : current,
      ),
    [],
  )

  const finish = useCallback(
    (id: string) =>
      setSession((current) =>
        current.delivery?.id === id &&
        JSON.stringify(current.draft) === JSON.stringify(current.delivery.source)
          ? emptySession(current.key)
          : current,
      ),
    [],
  )

  const restart = useCallback(
    () => setSession((current) => ({ ...emptySession(current.key), active: true })),
    [],
  )

  return useMemo(
    () => ({
      active,
      turns,
      draft,
      delivery,
      pending,
      setActive,
      send,
      deliver,
      consume,
      finish,
      restart,
    }),
    [active, turns, draft, delivery, pending, setActive, send, deliver, consume, finish, restart],
  )
}
