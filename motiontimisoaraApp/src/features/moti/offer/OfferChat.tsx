import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp } from 'lucide-react'

import { OFFER_MESSAGE_MAX } from '@/api/moti-offer'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { MESAJ_NU_E_POZA } from '@/lib/image-signature'
import { MotiAnswerView } from '../MotiAnswerView'
import type { MotiState } from '../moti-context'
import { OfferPhotoPicker, OfferPhotoPreview } from './OfferPhoto'
import type { OfferChatState } from './useOfferChat'

const COVER_PHOTO_NOTICE =
  'Coperta va fi publică: folosește o poză cu drept de publicare, fără copii identificabili. Pozele nefolosite fără rezervare pot fi șterse zilnic după peste 25 h; coperțile asociate rămân.'

const COVER_NOTICE_PATTERN = /copert[aă].*public|25\s*(?:de\s*)?(?:ore|h)\b/i
const PHOTO_ASK_PATTERN = /adaugă poza/i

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
  const [photoError, setPhotoError] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const { turns, pending, canConfirm, uncertain } = offer
  const last = turns.at(-1)
  const message = text.trim()
  const tooLong = text.length > OFFER_MESSAGE_MAX
  const showPhoto = offer.wantsPhoto && !pending && !uncertain
  const busy = checking && showPhoto
  const visiblePhotoError = showPhoto && photoError
  const blocked = busy || pending || uncertain || !message || tooLong
  const submitted = useRef<number | null>(null)
  const alreadyNoticed = turns.some((item) => COVER_NOTICE_PATTERN.test(item.text ?? ''))
  const photoAskTurn =
    alreadyNoticed
      ? undefined
      : turns.find((item) => PHOTO_ASK_PATTERN.test(item.text ?? '')) ??
        (offer.wantsPhoto && !offer.photo ? last : undefined)
  const describedBy = [
    tooLong ? 'moti-limit' : null,
    visiblePhotoError ? 'moti-photo-error' : null,
    'moti-privacy',
  ]
    .filter(Boolean)
    .join(' ')

  useLayoutEffect(() => {
    const input = field.current
    if (!input) return
    input.style.height = text ? 'auto' : ''
    if (text) input.style.height = input.scrollHeight + 2 + 'px'
  }, [text, showPhoto])

  useLayoutEffect(() => {
    if (pending) submitted.current = null
    const area = log.current
    if (area) area.scrollTop = area.scrollHeight
  }, [turns, pending, canConfirm, uncertain, busy, offer.photo])

  const focus = () =>
    (wide && !uncertain ? field.current : log.current)?.focus({ preventScroll: true })
  const send = () => {
    if (blocked) return
    offer.send(message)
    setText('')
    focus()
  }
  const confirm = () => {
    if (!last || !canConfirm || !uncertain || busy || pending || submitted.current === last.id)
      return
    submitted.current = last.id
    offer.confirm()
    focus()
  }
  const removePhoto = () => {
    setPhotoError(false)
    offer.attach(null)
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
            {photoAskTurn?.id === turn.id && (
              <p className="text-muted-foreground text-sm">{COVER_PHOTO_NOTICE}</p>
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
        {last && !pending && !busy && uncertain && canConfirm && (
          <div>
            <Button onClick={confirm}>Reîncearcă aceeași cerere</Button>
          </div>
        )}
      </div>
      <form
        className="shrink-0 px-3 pt-2 pb-1"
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
        {visiblePhotoError && (
          <p role="alert" id="moti-photo-error" className="text-destructive px-2 py-1 text-sm">
            {MESAJ_NU_E_POZA} Alege un fișier JPG, PNG sau WebP.
          </p>
        )}
        {busy && (
          <p role="status" className="text-muted-foreground px-2 py-1 text-sm">
            Verific poza…
          </p>
        )}
        <div className="border-input bg-muted/40 focus-within:ring-ring flex flex-col gap-1 rounded-3xl border p-1 focus-within:ring-2">
          {showPhoto && offer.photo && (
            <OfferPhotoPreview photo={offer.photo} disabled={busy} onRemove={removePhoto} />
          )}
          <div className="flex items-end gap-1">
            {showPhoto && (
              <OfferPhotoPicker
                hasPhoto={Boolean(offer.photo)}
                checking={busy}
                onChecking={setChecking}
                onError={setPhotoError}
                onAttach={offer.attach}
              />
            )}
            <Textarea
              ref={field}
              rows={1}
              aria-label="Mesaj pentru Moti"
              aria-describedby={describedBy}
              aria-invalid={tooLong}
              placeholder="Întreabă sau creează…"
              autoComplete="off"
              disabled={uncertain}
              readOnly={pending || busy}
              className="min-h-touch-target max-h-[min(8rem,24dvh)] min-w-0 flex-1 resize-none rounded-3xl border-0 py-2.5 shadow-none focus-visible:ring-0 focus-visible:outline-none md:text-base dark:bg-transparent"
              style={text ? undefined : { overflowY: 'hidden' }}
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
        </div>
      </form>
    </>
  )
}
