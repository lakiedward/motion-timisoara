import { useState } from 'react'
import { CircleAlert } from 'lucide-react'

import {
  FEEDBACK_TEXT_MAX,
  type FeedbackRecommendation,
  type FeedbackRound,
  type FeedbackSubmission,
} from '@/api/feedback/parent'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { StarRating } from '@/components/StarRating'
import { cn } from '@/lib/utils'
import {
  FEEDBACK_CHILD_DATA_NOTE,
  FEEDBACK_PRIVACY_NOTE,
  FEEDBACK_QUESTIONS,
  RECOMMEND_OPTIONS,
  type FeedbackTextField,
} from './feedback-copy'

interface FeedbackFormProps {
  round: FeedbackRound
  pending: boolean
  error: string | null
  onSubmit: (answer: FeedbackSubmission) => void
}

const SCORE_ERROR = 'Alege o notă de la 1 la 5.'

export function FeedbackForm({ round, pending, error, onSubmit }: FeedbackFormProps) {
  const questions = FEEDBACK_QUESTIONS[round.offerKind]
  const [score, setScore] = useState(0)
  const [scoreMissing, setScoreMissing] = useState(false)
  const [texts, setTexts] = useState<Record<FeedbackTextField, string>>({
    likedText: '',
    changeText: '',
    valueText: '',
  })
  const [recommend, setRecommend] = useState<FeedbackRecommendation | null>(null)

  const submit = () => {
    if (score < 1) {
      setScoreMissing(true)
      return
    }
    onSubmit({
      roundId: round.roundId,
      offerKind: round.offerKind,
      score,
      ...texts,
      wouldRecommend: questions.recommend ? recommend : null,
    })
  }

  return (
    <form
      noValidate
      aria-label="Formular de păreri"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      className="space-y-3"
    >
      <fieldset
        aria-describedby={scoreMissing ? 'feedback-score-error' : undefined}
        aria-invalid={scoreMissing || undefined}
        className="space-y-1"
      >
        <legend className="text-sm font-medium">
          {questions.score} <span className="text-destructive">*</span>
        </legend>
        <StarRating
          value={score}
          size={28}
          className="-ml-2"
          onChange={(value) => {
            setScore(value)
            setScoreMissing(false)
          }}
        />
        {scoreMissing ? (
          <p
            id="feedback-score-error"
            className="text-destructive flex items-center gap-1.5 text-xs font-medium"
          >
            <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
            {SCORE_ERROR}
          </p>
        ) : null}
      </fieldset>

      {questions.texts.map(({ field, label }) => {
        const id = `feedback-${field}`
        return (
          <div key={field} className="space-y-1.5">
            <div className="flex items-end justify-between gap-3">
              <Label htmlFor={id} className="leading-snug">
                {label}
              </Label>
              <span id={`${id}-count`} className="text-muted-foreground shrink-0 text-xs">
                {texts[field].length}/{FEEDBACK_TEXT_MAX}
              </span>
            </div>
            <Textarea
              id={id}
              rows={2}
              maxLength={FEEDBACK_TEXT_MAX}
              value={texts[field]}
              disabled={pending}
              aria-describedby={`${id}-count`}
              onChange={(event) =>
                setTexts((current) => ({
                  ...current,
                  [field]: event.target.value.slice(0, FEEDBACK_TEXT_MAX),
                }))
              }
              className="min-h-16"
            />
          </div>
        )
      })}
      <p className="text-muted-foreground -mt-1 text-xs">{FEEDBACK_CHILD_DATA_NOTE}</p>

      {questions.recommend ? (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">{questions.recommend}</legend>
          <div
            role="radiogroup"
            aria-label={questions.recommend}
            className="grid grid-cols-3 gap-2"
          >
            {RECOMMEND_OPTIONS.map((option) => {
              const selected = recommend === option.value
              return (
                <Button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  variant="outline"
                  disabled={pending}
                  onClick={() => setRecommend(selected ? null : option.value)}
                  className={cn(selected && 'border-primary bg-primary/10 text-primary')}
                >
                  {option.label}
                </Button>
              )
            })}
          </div>
        </fieldset>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="bg-destructive/10 text-destructive flex items-center gap-2 rounded-md px-3 py-2 text-sm"
        >
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <Button type="submit" className="w-full sm:w-auto" disabled={pending}>
        {pending ? 'Se trimite…' : 'Trimite părerea'}
      </Button>

      <p className="text-muted-foreground text-xs">{FEEDBACK_PRIVACY_NOTE}</p>
    </form>
  )
}
