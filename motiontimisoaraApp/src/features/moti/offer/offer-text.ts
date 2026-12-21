import type { OfferDraft, OfferKind } from '@/api/moti-offer'
import { weekdayLabel } from '@/lib/course-program/recurrence'
import type { MotiRole } from '../../../../../supabase/functions/_shared/moti/catalog'

export const KIND_LABEL: Record<OfferKind, string> = {
  course: 'Curs',
  activity: 'Activitate',
  camp: 'Tabără',
}

const KIND_PATH: Record<OfferKind, string> = {
  course: 'courses',
  activity: 'activities',
  camp: 'camps',
}

const LEFT_TO_PERSON: Record<OfferKind, string> = {
  course: 'sportul, locul, programul cu ore, prețul și poza',
  activity: 'sportul, locul, data, orele, prețul și poza',
  camp: 'perioada, locul, categoriile de vârstă, prețurile și poza',
}

export const offerPath = (kind: OfferKind, role: MotiRole) =>
  `/${role === 'CLUB' ? 'club' : 'coach'}/${KIND_PATH[kind]}/new`

export function leftToPerson(draft: OfferDraft, role: MotiRole) {
  const { kind, name, description, location } = draft
  const rest = location ? LEFT_TO_PERSON[kind].replace('locul, ', '') : LEFT_TO_PERSON[kind]
  return [
    ...(role === 'CLUB' && kind !== 'camp' ? ['antrenorul'] : []),
    ...(name ? [] : ['titlul']),
    ...(description ? [] : ['descrierea']),
    rest,
  ].join(', ')
}

export function draftRows(draft: OfferDraft) {
  const rows: [string, string | undefined][] = [
    ['Titlu', draft.name],
    ['Descriere', draft.description],
    ['Loc', draft.location],
    ['Zi', draft.weekday ? weekdayLabel(draft.weekday) : undefined],
  ]
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []))
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export interface OfferPlace {
  id: string
  name: string
  city: string | null
}

export function matchLocation(text: string, places: readonly OfferPlace[]): string | null {
  const wanted = plain(text)
  if (!wanted) return null
  const found = places.filter(
    ({ name, city }) =>
      plain(name) === wanted || (city !== null && plain(`${name} ${city}`) === wanted),
  )
  return found.length === 1 ? found[0].id : null
}
