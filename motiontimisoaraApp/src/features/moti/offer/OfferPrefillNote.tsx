import { weekdayLabel } from '@/lib/course-program/recurrence'
import type { OfferPrefill } from './useOfferPrefill'

const list = new Intl.ListFormat('ro', { type: 'conjunction' })

export function OfferPrefillNote({ prefill }: { prefill: OfferPrefill | null }) {
  if (!prefill) return null
  const { draft, filled, kept, cleared, placeMissing, messages } = prefill
  const touched = kept.length + cleared.length > 0
  return (
    <section
      aria-label="Ajutor de la Moti"
      className="bg-muted mt-4 space-y-2 rounded-xl p-4 text-sm"
    >
      <div role="status" className="space-y-2">
        <p>
          {filled.length > 0
            ? `Moti a completat o parte din formular. Verifică tot înainte să salvezi. Completate: ${list.format(filled)}.`
            : touched
              ? 'Moti nu a completat nimic nou.'
              : 'Moti nu a completat nimic. Completează tu formularul.'}
        </p>
        {kept.length > 0 ? <p>Am păstrat ce ai completat tu: {list.format(kept)}.</p> : null}
        {cleared.length > 0 ? <p>Am golit ce nu mai e în ofertă: {list.format(cleared)}.</p> : null}
      </div>
      {draft.location && placeMissing ? (
        <p className="wrap-anywhere">Alege tu locul din listă. Ai scris „{draft.location}”.</p>
      ) : null}
      {draft.weekday && draft.kind !== 'course' ? (
        <p>Ai spus {weekdayLabel(draft.weekday).toLowerCase()}. Alege tu data.</p>
      ) : null}
      {messages.length > 0 ? (
        <details>
          <summary className="text-primary min-h-touch-target cursor-pointer content-center font-medium">
            Ce ai scris în chat
          </summary>
          <ul className="space-y-1">
            {messages.map((message, index) => (
              <li key={index} className="wrap-anywhere whitespace-pre-line">
                {message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}
