import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { type OfferDraft, type OfferKind, type OfferReply } from '@/api/moti-offer'
import { MotiSaveError, saveMotiOffer } from '@/api/moti-save'
import { answerLocally, type MotiAnswer, type MotiContext } from '../answer'
import {
  help,
  confirmText,
  publishText,
  cancelText,
  privateMessage,
  unsafeOffer,
  interpret,
  review,
  type Step,
} from './dialogue'

export interface OfferTurn {
  id: number
  message: string
  reply: OfferReply | null
  answer?: MotiAnswer
  text?: string
  path?: string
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
  step?: Step
  request?: string
  uncertain: boolean
  pending: boolean
}

export interface OfferChatState extends Omit<Session, 'key'> {
  canConfirm: boolean
  canCancel: boolean
  wantsPhoto: boolean
  photo?: File
  attach: (file: File | null) => void
  confirm: () => void
  cancel: () => void
  show: (message: string, answer: MotiAnswer) => void
  setActive: (active: boolean) => void
  send: (message: string) => void
  deliver: (kind: OfferKind, path: string, at?: string) => string
  consume: (id: string) => void
  finish: (id: string) => void
  restart: () => void
}

const emptySession = (key: string | null): Session => ({
  key,
  active: false,
  request: undefined,
  step: undefined,
  draft: undefined,
  delivery: undefined,
  turns: [],
  pending: false,
  uncertain: false,
})
let nextTurnId = 1

function currentMessages(turns: OfferTurn[]) {
  const start = turns.map((turn) => turn.reply?.status).lastIndexOf('cancelled') + 1
  return turns
    .slice(start)
    .filter((turn) => turn.reply?.status !== 'stopped')
    .map((turn) => turn.message)
}

function turn(message: string, text?: string): OfferTurn {
  return { id: nextTurnId++, message, text, reply: null }
}
// UUIDv7 embeds the issue time in the key itself so expired requests cannot be replayed.
function requestKey() {
  const ms = Date.now().toString(16).padStart(12, '0')
  return ms.slice(0, 8) + '-' + ms.slice(8) + '-7' + crypto.randomUUID().slice(15)
}

export function useOfferChat(key: string | null, context: MotiContext | null): OfferChatState {
  const [stored, setSession] = useState<Session>(() => emptySession(key))
  if (stored.key !== key) setSession(emptySession(key))
  const state = stored.key === key ? stored : emptySession(key)
  const { pending, step, request, uncertain, draft, turns } = state
  const club = context?.role === 'CLUB'
  const current = useRef<Session | null>(null)
  useLayoutEffect(() => {
    current.current = state
    return () => {
      current.current = null
    }
  }, [state])
  const accept = () => !!key && !pending && current.current === state
  function update(next: Session) {
    current.current = next
    setSession(next)
  }
  function append(item: OfferTurn, fields: Partial<Session> = {}) {
    update({ ...state, ...fields, turns: [...turns, item].slice(-30) })
  }
  function respond(message: string, next: Step) {
    const { kind, name, description, weekday, location } = next.data
    append(turn(message, next.text), {
      step: next,
      request: next.ready ? requestKey() : undefined,
      draft: kind ? { kind, name, description, weekday, location } : undefined,
    })
  }
  function withSummary(message: string, answer: MotiAnswer) {
    return { ...turn(message, request ? step?.text : undefined), answer }
  }
  function show(message: string, answer: MotiAnswer) {
    if (accept() && !uncertain) append(withSummary(message, answer))
  }
  function cancel() {
    if (accept() && step && !uncertain)
      append(turn('Anulează', 'Am oprit pregătirea ofertei.'), emptySession(key))
  }
  function attach(file: File | null) {
    if (!accept() || uncertain || step?.data.kind !== 'camp') return
    respond(
      file ? 'Am ales coperta.' : 'Am scos coperta.',
      review({ ...step.data, hero: file ?? undefined }, club),
    )
  }
  async function confirm(message = 'Creează') {
    if (!accept() || !key || !step?.ready || !request) return
    const input = step.ready
    const item = turn(uncertain ? 'Reîncearcă aceeași cerere' : message)
    append(item, { pending: true })
    try {
      const result = await saveMotiOffer(input, request, key)
      if (current.current?.request !== request) return
      const text =
        input.kind === 'camp'
          ? 'Am creat tabăra „' + input.name + '”. Este publică.'
          : 'Am creat ciorna „' + input.name + '”. Nu este publicată.'
      append({ ...item, text, path: result.path }, emptySession(key))
    } catch (error) {
      if (current.current?.request !== request) return
      const unknown = !(error instanceof MotiSaveError) || error.uncertain
      const text = unknown
        ? (input.kind === 'camp'
            ? 'Tabăra poate fi deja publică.'
            : 'Nu am confirmarea salvării.') +
          ' Poți relua aceeași cerere în această filă timp de 24 de ore de la emiterea codului. Dacă închizi fila, verifică lista ofertelor înainte de a începe din nou.'
        : error.message
      append(
        { ...item, text },
        { pending: false, uncertain: unknown, request: unknown ? request : undefined },
      )
    }
  }
  async function send(raw: string) {
    const message = raw.trim()
    if (!accept() || uncertain || !context || !message) return
    if (confirmText(message) || publishText(message)) {
      if (request && step?.ready) {
        if ((step.ready.kind === 'camp') === publishText(message)) return confirm(message)
        append(turn(message, step.text))
        return
      }
      append(turn(message, 'Am nevoie de un rezumat complet înainte să creez oferta.'))
      return
    }
    if (cancelText(message) && step) return cancel()
    const guide = help(message, !!step)
    if (privateMessage(message) || (!guide && unsafeOffer(message))) {
      append(turn('Mesaj oprit', 'Nu am folosit mesajul. Scrie pe scurt, fără date personale.'), {
        request: undefined,
      })
      return
    }
    if (guide) {
      const item = turn(message)
      append(item, { pending: true })
      const answer = await answerLocally(message, context).catch(() => ({ kind: 'none' }) as const)
      if (current.current?.turns.at(-1)?.id === item.id)
        append({ ...item, answer, text: request ? step?.text : undefined }, { pending: false })
      return
    }
    respond(message, interpret(message, step?.data ?? {}, club, step?.waiting))
  }
  const setActive = useCallback(
    (active: boolean) => setSession((prev) => ({ ...prev, active })),
    [],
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

  function restart() {
    if (accept() && !uncertain) update(emptySession(key))
  }
  return {
    ...state,
    canConfirm: Boolean(request && !pending),
    canCancel: Boolean(step && !pending && !uncertain),
    wantsPhoto: step?.data.kind === 'camp' && !uncertain,
    photo: step?.data.hero,
    attach,
    send,
    show,
    cancel,
    confirm: () => void confirm(step?.ready?.kind === 'camp' ? 'Creează și publică' : 'Creează'),
    setActive,
    deliver,
    consume,
    finish,
    restart,
  }
}
