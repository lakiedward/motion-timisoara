import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp } from 'lucide-react'

import { OFFER_MESSAGE_MAX } from '@/api/moti-offer'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { OfferPhoto } from './OfferPhoto'
import { MotiAnswerView } from '../MotiAnswerView'
import type { MotiState } from '../moti-context'
import type { OfferChatState } from './useOfferChat'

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
  const [checking, setChecking] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const { turns, pending, canConfirm, canCancel, uncertain } = offer
  const last = turns.at(-1)
  const message = text.trim()
  const tooLong = text.length > OFFER_MESSAGE_MAX
  const blocked = checking || pending || uncertain || !message || tooLong
  const submitted = useRef<number | null>(null)

  useLayoutEffect(() => {
    const input = field.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = input.scrollHeight + 2 + 'px'
  }, [text])

  useLayoutEffect(() => {
    if (pending) submitted.current = null
    const area = log.current
    if (area) area.scrollTop = area.scrollHeight
  }, [turns, pending, canConfirm, canCancel, checking, offer.photo])

  const focus = () =>
    (wide && !uncertain ? field.current : log.current)?.focus({ preventScroll: true })
  const send = () => {
    if (blocked) return
    offer.send(message)
    setText('')
    focus()
  }
  const confirm = () => {
    if (!last || !canConfirm || checking || pending || message || submitted.current === last.id)
      return
    submitted.current = last.id
    offer.confirm()
    focus()
  }
  return (
    <>
      <div
        ref={log}
        role="log"
        tabIndex={0}
        aria-label="Conversația cu Moti"
        aria-live="polite"
        className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-6 wrap-anywhere focus-visible:outline-ring focus-visible:-outline-offset-2"
      >
        {turns.map((turn) => (
          <div key={turn.id} className="space-y-2">
            {turn.message &&
              turn.reply?.status !== 'stopped' &&
              turn.answer?.kind !== 'sensitive' && (
                <p className="bg-muted ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 whitespace-pre-wrap">
                  <span className="sr-only">Tu: </span>
                  {turn.message}
                </p>
              )}
            {turn.answer && <MotiAnswerView answer={turn.answer} moti={moti} />}
            {turn.text && (
              <p className="whitespace-pre-line">
                <span className="sr-only">Moti: </span>
                {turn.text}
              </p>
            )}
            {turn.path && /^\/(coach|club)\//.test(turn.path) && (
              <a
                href={turn.path}
                className="text-primary min-h-touch-target inline-flex items-center gap-2 underline underline-offset-4"
                onClick={(event) => {
                  event.preventDefault()
                  if (turn.path) moti.visitPath(turn.path)
                }}
              >
                Deschide oferta <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            )}
          </div>
        ))}
        {pending && <p className="text-muted-foreground">Moti lucrează…</p>}
        {(offer.wantsPhoto || offer.photo) && !pending && !uncertain && (
          <OfferPhoto offer={offer} checking={checking} setChecking={setChecking} />
        )}
        {last && !pending && !checking && (canConfirm || canCancel) && (
          <div className="flex flex-wrap gap-2">
            {canConfirm && (!offer.wantsPhoto || offer.photo || uncertain) && (
              <Button disabled={!!message} onClick={confirm}>
                {uncertain
                  ? 'Reîncearcă aceeași cerere'
                  : offer.wantsPhoto
                    ? 'Creează și publică'
                    : 'Creează'}
              </Button>
            )}
            {canCancel && !uncertain && (
              <Button
                variant="outline"
                onClick={() => {
                  offer.cancel()
                  setText('')
                  focus()
                }}
              >
                Anulează
              </Button>
            )}
          </div>
        )}
      </div>
      <form
        className="shrink-0 px-3 pb-2"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        {tooLong && (
          <p role="alert" id="moti-limit" className="text-destructive px-2 py-1 text-sm">
            Scurtează mesajul la {OFFER_MESSAGE_MAX} de caractere.
          </p>
        )}
        <div className="border-input bg-muted/40 focus-within:ring-ring flex items-end gap-1 rounded-3xl border p-1 focus-within:ring-2">
          <Textarea
            ref={field}
            rows={1}
            aria-label="Mesaj pentru Moti"
            aria-describedby={tooLong ? 'moti-limit moti-privacy' : 'moti-privacy'}
            aria-invalid={tooLong}
            placeholder="Întreabă sau descrie o ofertă…"
            autoComplete="off"
            disabled={uncertain}
            readOnly={pending || checking}
            className="min-h-touch-target max-h-[min(8rem,24dvh)] resize-none rounded-3xl border-0 py-2.5 shadow-none focus-visible:ring-0 md:text-base dark:bg-transparent"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (
                wide &&
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault()
                if (!event.repeat) send()
              }
            }}
          />
          <Button
            type="submit"
            size="icon"
            className="rounded-full"
            disabled={blocked}
            aria-label="Trimite"
          >
            <ArrowUp aria-hidden="true" className="size-5" />
          </Button>
        </div>
      </form>
    </>
  )
}
