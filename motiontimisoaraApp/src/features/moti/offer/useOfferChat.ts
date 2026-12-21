import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import {
  askMotiOfferChat,
  motiOfferEnabled,
  type ChatOfferDraft,
  type OfferDraft,
  type OfferKind,
  type OfferPhase,
  type OfferReply,
} from '@/api/moti-offer'
import { MotiSaveError, saveMotiOffer } from '@/api/moti-save'
import { answerLocally, type MotiAnswer, type MotiContext } from '../answer'
import {
  cancelText,
  confirmReplyFor,
  help,
  interpret,
  isConfirmOrCancelQuestion,
  isStrictConfirm,
  privateMessage,
  review,
  unsafeOffer,
  type Details,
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

const UNKNOWN_EDIT_TEXT =
  'Nu am înțeles modificarea. Scrie câmpul și valoarea, de exemplu „12 locuri”.'
const KEEP_READY_REPLIES = new Set([
  confirmReplyFor('needs_publish'),
  confirmReplyFor('is_draft'),
  confirmReplyFor('ambiguous'),
  confirmReplyFor('no_photo'),
])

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
  const start = turns.map((item) => item.reply?.status).lastIndexOf('cancelled') + 1
  return turns
    .slice(start)
    .filter((item) => item.reply?.status !== 'stopped')
    .map((item) => item.message)
}

function turn(message: string, text?: string): OfferTurn {
  return { id: nextTurnId++, message, text, reply: null }
}

function requestKey() {
  const ms = Date.now().toString(16).padStart(12, '0')
  return ms.slice(0, 8) + '-' + ms.slice(8) + '-7' + crypto.randomUUID().slice(15)
}

function toChatDraft(data?: Details): ChatOfferDraft | undefined {
  if (!data) return undefined
  const out: ChatOfferDraft = {}
  if (data.kind !== undefined) out.kind = data.kind
  if (data.name !== undefined) out.name = data.name
  if (data.description !== undefined) out.description = data.description
  if (data.sport !== undefined) out.sport = data.sport
  if (data.coach !== undefined) out.coach = data.coach
  if (data.location !== undefined) out.location = data.location
  if (data.capacity !== undefined) out.capacity = data.capacity
  if (data.price !== undefined) out.price = data.price
  if (data.adultPrice !== undefined) out.adultPrice = data.adultPrice
  if (data.ageFrom !== undefined) out.ageFrom = data.ageFrom
  if (data.ageTo !== undefined) out.ageTo = data.ageTo
  if (data.startDate !== undefined) out.startDate = data.startDate
  if (data.endDate !== undefined) out.endDate = data.endDate
  if (data.weekday !== undefined) out.weekday = data.weekday
  if (data.startTime !== undefined) out.startTime = data.startTime
  if (data.endTime !== undefined) out.endTime = data.endTime
  if (data.rules !== undefined) out.rules = data.rules
  return Object.keys(out).length ? out : undefined
}

function draftFromDetails(data: Details): OfferDraft | undefined {
  const { kind, name, description, weekday, location } = data
  return kind ? { kind, name, description, weekday, location } : undefined
}

function phaseOf(step?: Step, request?: string): OfferPhase {
  if (!step?.ready || !request) return 'collecting'
  return step.ready.kind === 'camp' ? 'ready_camp' : 'ready_draft'
}

function sameChatDraft(a?: ChatOfferDraft, b?: ChatOfferDraft): boolean {
  const left = a ?? {}
  const right = b ?? {}
  const keys = Array.from(new Set([...Object.keys(left), ...Object.keys(right)])) as Array<
    keyof ChatOfferDraft
  >
  return keys.every((key) => left[key] === right[key])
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
  function replaceLast(item: OfferTurn, fields: Partial<Session> = {}) {
    const base = current.current ?? state
    const list = base.turns.slice(0, -1)
    update({ ...base, ...fields, turns: [...list, item].slice(-30) })
  }
  function stepFields(next: Step) {
    return {
      step: next,
      request: next.ready ? requestKey() : undefined,
      draft: draftFromDetails(next.data),
    }
  }
  function respond(message: string, next: Step) {
    append(turn(message, next.text), stepFields(next))
  }
  function withSummary(message: string, answer: MotiAnswer) {
    return { ...turn(message, request ? step?.text : undefined), answer }
  }
  function show(message: string, answer: MotiAnswer) {
    if (accept() && !uncertain) append(withSummary(message, answer))
  }
  function cancel(message = 'Anulează') {
    if (accept() && step && !uncertain)
      append(turn(message, 'Am oprit pregătirea ofertei.'), emptySession(key))
  }
  function attach(file: File | null) {
    if (!accept() || uncertain || step?.data.kind !== 'camp') return
    respond(
      file ? 'Am ales coperta.' : 'Am scos coperta.',
      review({ ...step.data, hero: file ?? undefined }, club),
    )
  }
  async function executeConfirm(item: OfferTurn, existingTurn: boolean) {
    if (!key || !step?.ready || !request) return
    const input = step.ready
    if (existingTurn) replaceLast(item, { pending: true })
    else append(item, { pending: true })
    try {
      const result = await saveMotiOffer(input, request, key)
      if (current.current?.request !== request) return
      const text =
        input.kind === 'camp'
          ? 'Am creat tabăra „' + input.name + '”. Este publică.'
          : 'Am creat ciorna „' + input.name + '”. Nu este publicată.'
      replaceLast({ ...item, text, path: result.path }, emptySession(key))
    } catch (error) {
      if (current.current?.request !== request) return
      const unknown = !(error instanceof MotiSaveError) || error.uncertain
      const text = unknown
        ? (input.kind === 'camp'
            ? 'Tabăra poate fi deja publică.'
            : 'Nu am confirmarea salvării.') +
          ' Poți relua aceeași cerere în această filă timp de 24 de ore de la emiterea codului. Dacă închizi fila, verifică lista ofertelor înainte de a începe din nou.'
        : error.message
      replaceLast(
        { ...item, text },
        { pending: false, uncertain: unknown, request: unknown ? request : undefined },
      )
    }
  }
  async function confirm(message = 'Creează') {
    if (!accept() || !key || !step?.ready || !request) return
    const item = turn(uncertain ? 'Reîncearcă aceeași cerere' : message)
    return executeConfirm(item, false)
  }
  async function send(raw: string) {
    const message = raw.trim()
    if (!accept() || uncertain || !context || !message) return
    const phase = phaseOf(step, request)
    const hasPhoto = step?.data.kind === 'camp' ? Boolean(step.data.hero) : undefined
    const guide = help(message, !!step)
    if (privateMessage(message) || (!guide && unsafeOffer(message))) {
      append(turn('Mesaj oprit', 'Nu am folosit mesajul. Scrie pe scurt, fără date personale.'), {
        request: undefined,
      })
      return
    }
    if (cancelText(message) && step) return cancel(message)
    if (isConfirmOrCancelQuestion(message)) {
      const reason =
        phase === 'ready_camp' ? 'needs_publish' : phase === 'collecting' ? 'not_ready' : 'ambiguous'
      append(turn(message, confirmReplyFor(reason)))
      return
    }
    const decision = isStrictConfirm(message, phase, hasPhoto)
    if (decision.ok) return confirm(message)
    if (decision.reason) {
      if (decision.reason === 'not_ready' && step?.ready && !request) {
        const prompt =
          step.ready.kind === 'camp'
            ? 'Oferta este încă pregătită. Verifică detaliile și poza, apoi scrie din nou „Creează și publică” ca să confirmi sau „Anulează” ca să o oprești.'
            : 'Oferta este încă pregătită. Verifică detaliile de mai sus, apoi scrie din nou „Creează” ca să confirmi sau „Anulează” ca să o oprești.'
        append(turn(message, step.text + '\n' + prompt), { request: requestKey() })
        return
      }
      append(
        turn(message, confirmReplyFor(decision.reason)),
        decision.reason === 'negated' ? { request: undefined } : {},
      )
      return
    }
    if (guide) {
      const item = turn(message)
      append(item, { pending: true })
      const answer = await answerLocally(message, context).catch(() => ({ kind: 'none' }) as const)
      if (current.current?.turns.at(-1)?.id === item.id)
        replaceLast({ ...item, answer, text: request ? step?.text : undefined }, { pending: false })
      return
    }
    const initial = step?.data ?? {}
    const localStep = interpret(message, initial, club, step?.waiting)
    const isUnknownLocal = localStep.text === UNKNOWN_EDIT_TEXT
    const isLocalError = !localStep.ready && localStep.data === initial && !isUnknownLocal
    if (isLocalError) {
      respond(message, localStep)
      return
    }
    const directWaiting =
      Boolean(step?.waiting) &&
      localStep.data !== initial &&
      (step?.waiting === 'description' ||
        (step?.waiting !== undefined &&
          ['price', 'capacity', 'name', 'location', 'sport', 'coach'].includes(step.waiting) &&
          localStep.data[step.waiting] !== step.data[step.waiting]))
    if (directWaiting || !motiOfferEnabled()) {
      respond(message, localStep)
      return
    }
    const item = turn(message)
    append(item, { pending: true })
    const remote = await askMotiOfferChat({
      message,
      phase,
      draft: toChatDraft(step?.data),
      hasPhoto,
      as: context.role === 'CLUB' && context.as === 'club' ? 'club' : undefined,
    })
    if (current.current?.turns.at(-1)?.id !== item.id) return
    if (remote.status === 'unavailable') {
      replaceLast({ ...item, text: localStep.text }, { pending: false, ...stepFields(localStep) })
      return
    }
    if (remote.status === 'stopped') {
      replaceLast(
        {
          ...item,
          message: 'Mesaj oprit',
          text: 'Nu am folosit mesajul. Scrie pe scurt, fără date personale.',
        },
        { pending: false, request: undefined },
      )
      return
    }
    if (remote.status === 'cancelled') {
      if (step) {
        replaceLast({ ...item, text: 'Am oprit pregătirea ofertei.' }, emptySession(key))
      } else {
        replaceLast({ ...item, text: 'Nu există o ofertă în pregătire.' }, { pending: false })
      }
      return
    }
    if (remote.status === 'help') {
      const answer = await answerLocally(message, context).catch(() => ({ kind: 'none' }) as const)
      if (current.current?.turns.at(-1)?.id !== item.id) return
      replaceLast({ ...item, answer, text: request ? step?.text : undefined }, { pending: false })
      return
    }
    if (remote.status === 'confirm') {
      if (step?.ready && request) {
        const matchesKind = (step.ready.kind === 'camp') === (remote.action === 'publish')
        const photoOk = step.ready.kind !== 'camp' || Boolean(step.data.hero)
        if (matchesKind && photoOk) return executeConfirm(item, true)
      }
      const reason =
        phase === 'ready_camp'
          ? step?.data.hero
            ? 'needs_publish'
            : 'no_photo'
          : phase === 'ready_draft'
            ? 'is_draft'
            : 'not_ready'
      replaceLast({ ...item, text: confirmReplyFor(reason) }, { pending: false })
      return
    }
    if (remote.status === 'proposal') {
      const merged: Details = {
        ...remote.draft,
        ...(step?.data.hero ? { hero: step.data.hero } : {}),
      }
      const next = review(merged, club)
      replaceLast({ ...item, text: next.text }, { pending: false, ...stepFields(next) })
      return
    }
    const text = remote.reply ?? UNKNOWN_EDIT_TEXT
    const keepReady =
      phase !== 'collecting' &&
      KEEP_READY_REPLIES.has(text) &&
      (!remote.draft || sameChatDraft(remote.draft, toChatDraft(step?.data)))
    replaceLast(
      { ...item, text },
      {
        pending: false,
        ...(keepReady ? {} : { request: undefined }),
      },
    )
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
      setSession((prev) => ({ ...prev, delivery: next }))
      return next.id
    },
    [draft, turns],
  )
  const consume = useCallback(
    (id: string) =>
      setSession((prev) =>
        prev.delivery?.id === id ? { ...prev, delivery: { ...prev.delivery, used: true } } : prev,
      ),
    [],
  )
  const finish = useCallback(
    (id: string) =>
      setSession((prev) =>
        prev.delivery?.id === id &&
        JSON.stringify(prev.draft) === JSON.stringify(prev.delivery.source)
          ? emptySession(prev.key)
          : prev,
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
    cancel: () => cancel('Anulează'),
    confirm: () => void confirm(step?.ready?.kind === 'camp' ? 'Creează și publică' : 'Creează'),
    setActive,
    deliver,
    consume,
    finish,
    restart,
  }
}
