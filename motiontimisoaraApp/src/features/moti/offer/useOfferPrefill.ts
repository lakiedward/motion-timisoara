import { useEffect, useRef, useState } from 'react'
import type { FieldValues, Path, UseFormGetValues, UseFormSetValue } from 'react-hook-form'
import { useLocation } from 'react-router-dom'

import { slugDinTitlu } from '@/api/camps-admin'
import type { OfferDraft, OfferKind } from '@/api/moti-offer'
import { weekdayLabel, type CourseProgramDay } from '@/lib/course-program/recurrence'
import { useMoti } from '../moti-context'
import { matchLocation, type OfferPlace } from './offer-text'

export interface OfferPrefill {
  id: string
  draft: OfferDraft
  messages: string[]
  filled: string[]
  kept: string[]
  cleared: string[]
  placeMissing: boolean
  saved: () => void
}

export function useOfferPrefill<T extends FieldValues>({
  kind,
  active,
  locations,
  getValues,
  setValue,
}: {
  kind: OfferKind
  active: boolean
  locations: readonly OfferPlace[] | null
  getValues: UseFormGetValues<T>
  setValue: UseFormSetValue<T>
}): OfferPrefill | null {
  const { pathname, key, state } = useLocation()
  const offer = useMoti()?.offer
  const offered = offer?.delivery
  const consume = offer?.consume
  const finish = offer?.finish
  const opened = (state as { motiOffer?: unknown } | null)?.motiOffer
  const delivery =
    active &&
    offered?.draft.kind === kind &&
    !offered.used &&
    offered.path === pathname &&
    (offered.at === key || opened === offered.id)
      ? offered
      : null
  const ready = delivery !== null && (!delivery.draft.location || locations !== null)
  const applied = useRef<string | null>(null)
  const put = useRef<Record<string, string>>({})
  const [prefill, setPrefill] = useState<(OfferPrefill & { visit: string }) | null>(null)

  useEffect(() => {
    if (!ready || applied.current === delivery.id) return
    applied.current = delivery.id
    const { draft, id, messages } = delivery
    const filled: string[] = []
    const kept: string[] = []
    const cleared: string[] = []
    const apply = (field: string, value: string, label: string) => {
      const path = field as Path<T>
      const current = String(getValues(path) ?? '').trim()
      const ours = current !== '' && put.current[field] === current
      if (current && !ours) {
        if (value && value !== current) kept.push(label)
        return false
      }
      if (value !== current) setValue(path, value as T[Path<T>], { shouldDirty: true })
      put.current[field] = value
      if (value) filled.push(label)
      else if (ours) cleared.push(label)
      return true
    }
    const name = draft.name ?? ''
    if (kind === 'camp') {
      if (apply('title', name, 'titlul')) apply('slug', slugDinTitlu(name), 'adresa paginii')
    } else {
      apply('name', name, 'titlul')
    }
    apply('description', draft.description ?? '', 'descrierea')
    apply('location_id', matchLocation(draft.location ?? '', locations ?? []) ?? '', 'locul')
    if (kind === 'course') {
      const path = 'program' as Path<T>
      const program = getValues(path) as CourseProgramDay[]
      const days = JSON.stringify(program.filter((day) => day.enabled))
      const free = !program.some((day) => day.enabled)
      const ours = !free && put.current.program === days
      if (free || ours) {
        if (draft.weekday || ours) {
          const next = program.map((day) => ({ ...day, enabled: day.iso === draft.weekday }))
          setValue(path, next as T[Path<T>], { shouldDirty: true })
          put.current.program = JSON.stringify(next.filter((day) => day.enabled))
        }
        if (draft.weekday) filled.push(`ziua de ${weekdayLabel(draft.weekday).toLowerCase()}`)
        else if (ours) cleared.push('ziua')
      } else if (
        draft.weekday &&
        !program.some((day) => day.enabled && day.iso === draft.weekday)
      ) {
        kept.push('programul')
      }
    }
    setPrefill({
      id,
      visit: key,
      draft,
      messages,
      filled,
      kept,
      cleared,
      placeMissing: !getValues('location_id' as Path<T>),
      saved: () => finish?.(id),
    })
    consume?.(id)
  }, [ready, delivery, kind, key, locations, getValues, setValue, consume, finish])

  return active && prefill?.visit === key ? prefill : null
}
