import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, SendHorizontal } from 'lucide-react'

import {
  OFFER_KINDS,
  OFFER_MESSAGE_MAX,
  type OfferDraft,
  type OfferKind,
  type OfferReply,
} from '@/api/moti-offer'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  visibleGuides,
  type MotiRole,
} from '../../../../../supabase/functions/_shared/moti/catalog'
import { matchLocally } from '../match'
import type { MotiState } from '../moti-context'
import type { OfferChatState } from './useOfferChat'
import { draftRows, KIND_LABEL, leftToPerson } from './offer-text'

const NOT_NOW = 'Nu pot pregăti oferta acum. Poți completa direct formularul.'
const UNAVAILABLE = {
  off: NOT_NOW,
  limit: 'Ai atins limita de mesaje. Încearcă mai târziu sau completează direct formularul.',
  failed: NOT_NOW,
}

function replyText(reply: OfferReply): string {
  switch (reply.status) {
    case 'cancelled':
      return 'Am renunțat la ofertă. Scrie când vrei una nouă.'
    case 'unavailable':
      return UNAVAILABLE[reply.reason]
    case 'stopped':
      return (
        reply.reply ??
        'Mesajul pare să conțină date personale, așa că nu l-am folosit. Scoate numele, contactele și datele de sănătate sau deschide formularul gol.'
      )
    case 'proposal':
      return reply.note ?? 'Uite ce am înțeles.'
    case 'form':
      return reply.reply ?? 'Cifrele le pui tu în formular.'
    case 'clarify':
      return reply.reply ?? 'Ce vrei să adaugi: un curs, o activitate sau o tabără?'
  }
}

function DraftCard({ draft, role }: { draft: OfferDraft; role: MotiRole }) {
  return (
    <div className="space-y-2 rounded-xl border p-3 text-sm">
      <p className="font-semibold">{KIND_LABEL[draft.kind]}</p>
      <dl className="space-y-1">
        {draftRows(draft).map((row) => (
          <div key={row.label} className="flex gap-2">
            <dt className="text-muted-foreground shrink-0">{row.label}:</dt>
            <dd className="min-w-0 wrap-anywhere whitespace-pre-line">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground">
        Completezi tu în formular: {leftToPerson(draft, role)}. Titlul și descrierea sunt publice.
      </p>
    </div>
  )
}

function FormButtons({
  draft,
  stopped,
  openForm,
  restart,
}: {
  draft?: OfferDraft
  stopped: boolean
  openForm: (kind: OfferKind) => void
  restart: () => void
}) {
  if (draft) {
    const empty = stopped && draftRows(draft).length === 0
    return (
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => openForm(draft.kind)}>
          {empty ? 'Deschide formularul gol' : 'Deschide formularul'}
          <ArrowRight aria-hidden="true" />
        </Button>
        <Button variant="outline" onClick={restart}>
          Altă ofertă
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-sm">
        {stopped ? 'Deschide formularul gol pentru:' : 'Sau deschide direct formularul pentru:'}
      </p>
      <div className="flex flex-wrap gap-2">
        {OFFER_KINDS.map((kind) => (
          <Button key={kind} variant="outline" onClick={() => openForm(kind)}>
            {KIND_LABEL[kind]}
          </Button>
        ))}
      </div>
    </div>
  )
}

export function OfferChat({
  moti,
  offer,
  wide,
}: {
  moti: MotiState
  offer: OfferChatState
  wide: boolean
}) {
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const { turns, draft, pending } = offer
  const { role, platform } = moti.context
  useEffect(() => {
    if (turns.length > 0) endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [turns])

  const guideFor = (message: string) => {
    const found = matchLocally(message, visibleGuides(role, platform))
    return found.kind === 'match' ? found.guide : null
  }

  const focusChat = () => (wide ? fieldRef.current : logRef.current)?.focus({ preventScroll: true })

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const message = text.trim()
    if (!message || pending) return
    setText('')
    offer.send(message)
    focusChat()
  }

  return (
    <>
      <div
        ref={logRef}
        role="region"
        tabIndex={-1}
        aria-label="Conversația despre ofertă"
        className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-4 py-3 outline-none"
      >
        <section
          aria-labelledby="moti-offer-note"
          className="bg-muted space-y-2 rounded-xl p-3 text-sm"
        >
          <h3 id="moti-offer-note" className="font-semibold">
            Înainte să scrii
          </h3>
          <p>
            Spune-mi ce ofertă vrei: numele, locul și ziua. Completez ce înțeleg, iar restul adaugi
            tu în formular.
          </p>
          <p>
            Nu scrie nume de copii sau părinți, telefoane, adrese de acasă ori date de sănătate.
          </p>
        </section>
        <p className="text-sm">
          Spune ce vrei să oferi. De exemplu: „Curs numit Delfinii, lunea, la Bazinul Olimpic”.
        </p>
        <div aria-live="polite" className="space-y-4">
          {turns.map(({ id, message, reply }) => {
            const guide = reply?.status === 'clarify' && !reply.draft ? guideFor(message) : null
            return (
              <div key={id} className="space-y-2">
                <p className="bg-muted ml-auto w-fit max-w-[85%] rounded-xl px-3 py-2 text-sm wrap-anywhere whitespace-pre-line">
                  <span className="sr-only">Tu: </span>
                  {message}
                </p>
                {reply ? (
                  <p className="text-sm wrap-anywhere">{replyText(reply)}</p>
                ) : (
                  <p role="status" className="text-muted-foreground text-sm">
                    Moti pregătește oferta…
                  </p>
                )}
                {reply?.status === 'proposal' ? (
                  <DraftCard draft={reply.draft} role={role} />
                ) : null}
                {guide ? (
                  <Button
                    variant="outline"
                    className="min-h-touch-target justify-start text-left whitespace-normal wrap-anywhere"
                    onClick={() => {
                      offer.setActive(false)
                      moti.pick(guide)
                    }}
                  >
                    Vezi ghidul: {guide.title}
                  </Button>
                ) : null}
              </div>
            )
          })}
        </div>
        {pending ? null : (
          <FormButtons
            draft={draft}
            stopped={turns.at(-1)?.reply?.status === 'stopped'}
            openForm={moti.openForm}
            restart={() => {
              offer.restart()
              setText('')
              focusChat()
            }}
          />
        )}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="flex items-end gap-2 border-t p-3">
        <Textarea
          ref={fieldRef}
          aria-label="Ce vrei să oferi"
          placeholder="Descrie oferta…"
          rows={2}
          className="max-h-32"
          value={text}
          maxLength={OFFER_MESSAGE_MAX}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            const sends = wide && event.key === 'Enter' && !event.shiftKey
            if (!sends || event.nativeEvent.isComposing) return
            event.preventDefault()
            submit()
          }}
        />
        <Button type="submit" size="icon" aria-label="Trimite" disabled={!text.trim() || pending}>
          <SendHorizontal aria-hidden="true" />
        </Button>
      </form>
    </>
  )
}
