import { useState } from 'react'
import { ArrowRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  MOTI_CATEGORIES,
  visibleGuides,
  type MotiGuide,
} from '../../../../supabase/functions/_shared/moti/catalog'
import type { ChoiceReason, MotiAnswer } from './answer'
import type { MotiState } from './moti-context'

const CHOICE_TEXT: Record<ChoiceReason, string> = {
  unsure: 'Nu sunt sigur ce cauți. Te referi la:',
  vague: 'Spune-mi puțin mai precis. Te referi la:',
  category: 'Ce vrei să faci?',
  rate: 'La cursuri alegi prețul pe ședință sau pe pachet. Nu există un tarif săptămânal separat. Ce vrei să modifici?',
  duration: 'Pentru o singură zi alege o activitate. Pentru mai multe zile, o tabără.',
}

const chipClassName =
  'min-h-touch-target w-full justify-start whitespace-normal wrap-anywhere rounded-xl px-3 py-2 text-left'

function GuideAnswer({ guide, go }: { guide: MotiGuide; go: MotiState['go'] }) {
  const [steps, setSteps] = useState(false)
  return (
    <div className="space-y-2">
      <p className="text-sm wrap-anywhere">{guide.answer}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => go(guide)}>
          {guide.destination.label}
          <ArrowRight aria-hidden="true" />
        </Button>
        <Button variant="outline" aria-expanded={steps} onClick={() => setSteps((v) => !v)}>
          {steps ? 'Ascunde pașii' : 'Arată-mi pașii'}
        </Button>
      </div>
      {steps ? (
        <ol className="list-decimal space-y-1 pl-5 text-sm wrap-anywhere">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

export function MotiAnswerView({ answer, moti }: { answer: MotiAnswer; moti: MotiState }) {
  if (answer.kind === 'guide') return <GuideAnswer guide={answer.guide} go={moti.go} />
  if (answer.kind === 'notice') return <p className="text-sm wrap-anywhere">{answer.text}</p>
  if (answer.kind === 'sensitive') {
    return (
      <p className="text-sm">
        {answer.source === 'local'
          ? 'Întrebarea a rămas pe dispozitiv.'
          : 'Motion a primit întrebarea și a oprit-o înainte să ajungă la AI.'}{' '}
        Scoate datele personale (nume, telefon, email, CNP, card) și întreabă din nou.
      </p>
    )
  }
  if (answer.kind === 'choices' && answer.guides.length > 0) {
    return (
      <div className="space-y-2">
        <p className="text-sm">{CHOICE_TEXT[answer.reason]}</p>
        <div className="flex flex-col gap-2">
          {answer.guides.map((guide) => (
            <Button
              key={guide.id}
              variant="outline"
              className={chipClassName}
              onClick={() => moti.pick(guide)}
            >
              {guide.title}
            </Button>
          ))}
        </div>
      </div>
    )
  }
  const available = visibleGuides(moti.context.role, moti.context.platform)
  const intro =
    answer.kind === 'choices'
      ? answer.reason === 'unsure'
        ? 'Nu am încă un ghid pentru asta. Alege un subiect:'
        : 'Spune-mi puțin mai precis ce vrei să faci. Alege un subiect:'
      : answer.kind === 'none' && answer.missing
        ? `Motion nu are ${answer.missing.label}, așa că nu-ți pot arăta un drum pentru asta. Alege alt subiect:`
        : 'Nu am încă un ghid pentru asta. Alege un subiect:'
  return (
    <div className="space-y-2">
      <p className="text-sm wrap-anywhere">{intro}</p>
      <div className="flex flex-wrap gap-2">
        {MOTI_CATEGORIES.filter((category) => available.some((g) => g.category === category)).map((category) => (
          <Button key={category} variant="outline" onClick={() => moti.browse(category)}>
            {category}
          </Button>
        ))}
      </div>
    </div>
  )
}
