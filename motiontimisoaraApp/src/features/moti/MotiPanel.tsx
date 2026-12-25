import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, SendHorizontal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { suggestionsFor, type MotiGuide } from '../../../../supabase/functions/_shared/moti/catalog'
import { MOTI_QUESTION_MAX } from '../../../../supabase/functions/_shared/moti/privacy'
import { MOTI_MODEL_LAUNCHED, useMoti, type MotiState } from './moti-context'
import { MotiAnswerView } from './MotiAnswerView'
import { OfferChat } from './offer/OfferChat'

function Suggestions({
  guides,
  pick,
  collapsed,
}: {
  guides: MotiGuide[]
  pick: MotiState['pick']
  collapsed: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  if (guides.length === 0) return null
  const shown = !collapsed || expanded
  return (
    <section aria-labelledby="moti-suggestions" className="space-y-2">
      {collapsed ? (
        <Button
          id="moti-suggestions"
          variant="ghost"
          aria-expanded={expanded}
          className="text-muted-foreground -mx-3 px-3 text-xs"
          onClick={() => setExpanded((value) => !value)}
        >
          Sugestii pentru ecranul ăsta
          <ChevronDown
            aria-hidden="true"
            className={cn('transition-transform', expanded && 'rotate-180')}
          />
        </Button>
      ) : (
        <h3 id="moti-suggestions" className="text-muted-foreground text-xs font-medium">
          Sugestii pentru ecranul ăsta
        </h3>
      )}
      {shown ? (
        <div className="flex flex-col gap-2">
          {guides.map((guide) => (
            <Button
              key={guide.id}
              variant="outline"
              className="min-h-touch-target w-full justify-start rounded-xl px-3 py-2 text-left whitespace-normal wrap-anywhere"
              onClick={() => pick(guide)}
            >
              {guide.title}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  )
}

function GuideChat({ moti }: { moti: MotiState }) {
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const { exchanges } = moti
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [exchanges])
  const { screen, role, platform } = moti.context
  const suggestions = suggestionsFor(screen, role, platform)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const question = text.trim()
    if (!question) return
    setText('')
    moti.ask(question)
  }

  return (
    <>
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-4 py-3">
        <Suggestions
          key={moti.exchanges.length === 0 ? 'open' : 'collapsed'}
          guides={suggestions}
          pick={moti.pick}
          collapsed={moti.exchanges.length > 0}
        />
        <div aria-live="polite" className="space-y-4">
          {moti.exchanges.map((exchange) => (
            <div key={exchange.id} className="space-y-2">
              <p className="bg-muted ml-auto w-fit max-w-[85%] rounded-xl px-3 py-2 text-sm wrap-anywhere">
                <span className="sr-only">Tu: </span>
                {exchange.question}
              </p>
              {exchange.answer ? (
                <MotiAnswerView answer={exchange.answer} moti={moti} />
              ) : (
                <p role="status" className="text-muted-foreground text-sm">
                  Moti caută…
                </p>
              )}
            </div>
          ))}
        </div>
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t p-3">
        <Input
          aria-label="Întrebarea ta"
          placeholder="Întreabă ceva…"
          value={text}
          maxLength={MOTI_QUESTION_MAX}
          enterKeyHint="send"
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" size="icon" aria-label="Trimite" disabled={!text.trim()}>
          <SendHorizontal aria-hidden="true" />
        </Button>
      </form>
    </>
  )
}

export function MotiPanel() {
  const moti = useMoti()
  if (!moti) return null
  const wide = moti.open && !!window.matchMedia?.('(min-width: 1024px)').matches
  const { offer } = moti
  const unified = offer && moti.context.platform === 'web'
  const aiActive = MOTI_MODEL_LAUNCHED && Boolean(unified || import.meta.env.VITE_MOTI_AI === '1')

  return (
    <Sheet open={moti.open} onOpenChange={moti.setOpen}>
      <SheetContent
        side={wide ? 'right' : 'bottom'}
        data-moti-panel=""
        className={cn(
          'gap-0 p-0',
          unified && !wide && 'h-[min(85dvh,42rem)]',
          wide ? 'w-full sm:max-w-md' : 'max-h-[85dvh] rounded-t-2xl sm:mx-auto sm:max-w-lg',
        )}
      >
        <SheetHeader className="shrink-0 border-b px-4 py-4 pr-14">
          <SheetTitle>{unified ? 'Moti' : 'Moti · Ajutor'}</SheetTitle>
          <SheetDescription className={unified ? 'sr-only' : undefined}>
            {unified
              ? 'Întreabă despre Motion sau descrie oferta pe care vrei să o creezi.'
              : 'Îți arăt unde găsești lucrurile. Nu completez și nu salvez nimic în locul tău.'}
          </SheetDescription>
        </SheetHeader>
        {unified ? (
          <OfferChat key={moti.context.role} moti={moti} offer={offer} wide={wide} />
        ) : (
          <GuideChat moti={moti} />
        )}
        <div
          id="moti-privacy"
          className="text-muted-foreground flex shrink-0 items-center justify-between gap-2 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-sm leading-5"
        >
          <p className="min-w-0">
            {aiActive
              ? 'Moti e un asistent AI (OpenAI) și poate greși. Nu scrie date personale.'
              : 'Moti e un asistent automat și poate greși. Nu scrie date personale.'}
            {unified && aiActive && !offer.turns.length && (
              <>
                {' '}
                Mesajul poate ajunge la OpenAI (GPT-6 Luna) după filtrare automată, care poate scăpa
                unele date. Nu scrie nume de copii sau părinți, telefoane, adrese ori date de
                sănătate.
              </>
            )}
          </p>
          <Link
            to="/confidentialitate#furnizori-si-control"
            className="text-primary min-h-touch-target min-w-touch-target inline-flex shrink-0 items-center justify-center underline underline-offset-4"
            onClick={() => moti.setOpen(false)}
          >
            Detalii
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  )
}
