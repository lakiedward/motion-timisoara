import { useEffect, useRef, useState } from 'react'
import { SendHorizontal } from 'lucide-react'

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
import { useMoti, type MotiState } from './moti-context'
import { MotiAnswerView } from './MotiAnswerView'

function Suggestions({ guides, pick }: { guides: MotiGuide[]; pick: MotiState['pick'] }) {
  if (guides.length === 0) return null
  return (
    <section aria-labelledby="moti-suggestions" className="space-y-2">
      <h3 id="moti-suggestions" className="text-muted-foreground text-xs font-medium">
        Sugestii pentru ecranul ăsta
      </h3>
      <div className="flex flex-col gap-2">
        {guides.map((guide) => (
          <Button
            key={guide.id}
            variant="outline"
            className="min-h-touch-target w-full justify-start rounded-xl px-3 py-2 text-left whitespace-normal"
            onClick={() => pick(guide)}
          >
            {guide.title}
          </Button>
        ))}
      </div>
    </section>
  )
}

export function MotiPanel() {
  const moti = useMoti()
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const exchanges = moti?.exchanges
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [exchanges])
  if (!moti) return null
  const wide = moti.open && !!window.matchMedia?.('(min-width: 1024px)').matches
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
    <Sheet open={moti.open} onOpenChange={moti.setOpen}>
      <SheetContent
        side={wide ? 'right' : 'bottom'}
        data-moti-panel=""
        className={cn(
          'gap-0 p-0',
          wide ? 'w-full sm:max-w-md' : 'max-h-dvh rounded-t-2xl sm:mx-auto sm:max-w-lg',
        )}
      >
        <SheetHeader className="border-b px-4 py-3 pr-14">
          <SheetTitle>Moti · Ajutor</SheetTitle>
          <SheetDescription>
            Îți arăt unde găsești lucrurile. Nu completez și nu salvez nimic în locul tău.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {moti.exchanges.length === 0 ? (
            <Suggestions guides={suggestions} pick={moti.pick} />
          ) : null}
          <div aria-live="polite" className="space-y-4">
            {moti.exchanges.map((exchange) => (
              <div key={exchange.id} className="space-y-2">
                <p className="bg-muted ml-auto w-fit max-w-[85%] rounded-xl px-3 py-2 text-sm">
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
      </SheetContent>
    </Sheet>
  )
}
