import { z } from 'zod'
import { esteImagine, micsoreazaPoza, TIPURI_POZA } from '@/lib/media'
import { supabase } from '@/lib/supabase'
import { parseScaledDecimal } from '@/lib/pricing/offer-currency'
import { courseProgramIssue } from '@/lib/course-program/recurrence'
import { campRulesForSave } from '@/lib/camp-rules'
import { GOL, schema } from '@/features/camps/camp-form-schema'
import { ofertaDinDraft } from '@/features/camps/camp-form-totals'
import type { Json } from '@/lib/database.types'

export interface MotiOfferInput {
  kind: 'course' | 'activity' | 'camp'
  name: string
  description?: string
  sport?: string
  coach?: string
  location: string
  capacity: number
  price: number
  startDate?: string
  endDate?: string
  weekday?: number
  startTime?: string
  endTime?: string
  hero?: File
  rules?: string
  ageFrom?: number
  ageTo?: number
  adultPrice?: number
}

export class MotiSaveError extends Error {
  readonly uncertain: boolean
  constructor(message: string, uncertain = false) {
    super(message)
    this.uncertain = uncertain
  }
}

const unknownResult = () =>
  new MotiSaveError('Nu am confirmarea salvării. Reîncearcă aceeași cerere.', true)
const invalid = () => new MotiSaveError('Verifică datele ofertei înainte de salvare.')
const date = z.string().date()
const uuid = z.string().uuid()
const clock = /^([01]\d|2[0-3]):[0-5]\d$/

function payload(input: MotiOfferInput, club: boolean): Record<string, Json | undefined> {
  const { kind, capacity, price, startDate, endDate, weekday, startTime, endTime } = input
  const name = input.name?.trim()
  const location = input.location?.trim()
  const description = input.description?.trim() || ''
  const amount = parseScaledDecimal(String(price), 2)
  if (
    !name ||
    name.length < 3 ||
    name.length > 120 ||
    !location ||
    description.length > 2000 ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    capacity > 2147483647 ||
    !Number.isFinite(price) ||
    amount === null
  )
    throw invalid()
  const base = { kind, name, description, location, capacity, amount }
  if (kind === 'camp') {
    if (
      !date.safeParse(startDate).success ||
      !date.safeParse(endDate).success ||
      !Number.isFinite(input.adultPrice)
    )
      throw invalid()
    const components = (value: number | undefined) => [
      { name: 'Participare', amount_lei: String(value) },
    ]
    const parsed = schema.safeParse({
      ...GOL,
      title: name,
      slug: 'tabara-moti',
      period_start: startDate,
      period_end: endDate,
      rules: input.rules ?? '',
      varste: [
        {
          age_from: String(input.ageFrom),
          age_to: String(input.ageTo),
          componente: components(price),
        },
      ],
      adult: { componente: components(input.adultPrice) },
    })
    if (!parsed.success) throw invalid()
    const offer = ofertaDinDraft(parsed.data)
    return {
      ...base,
      startDate,
      endDate,
      rules: campRulesForSave(parsed.data.rules),
      ages: offer.agePrices,
      adult: offer.adultPrice,
    }
  }
  const sport = input.sport?.trim()
  const coach = club ? input.coach?.trim() : undefined
  if (
    !description ||
    !sport ||
    (club && !coach) ||
    input.rules?.trim() ||
    !startTime ||
    !endTime ||
    !clock.test(startTime) ||
    !clock.test(endTime) ||
    courseProgramIssue([{ iso: weekday ?? 1, enabled: true, start: startTime, end: endTime }])
  )
    throw invalid()
  const timed = { ...base, sport, coach, startTime, endTime }
  if (kind === 'activity' && date.safeParse(startDate).success) return { ...timed, startDate }
  if (kind === 'course' && weekday && Number.isInteger(weekday) && weekday >= 1 && weekday <= 7)
    return { ...timed, weekday }
  throw invalid()
}

const refusals: Record<string, string> = {
  MOTI_LOCATION: 'Alege o locație activă cu nume unic din cont.',
  MOTI_SPORT: 'Verifică denumirea sportului.',
  MOTI_COACH: 'Alege un antrenor cu nume unic din club.',
  MOTI_DATE: 'Verifică data și orele.',
}

export async function saveMotiOffer(
  input: MotiOfferInput,
  requestId: string,
  ownerKey: string,
): Promise<{ id: string; path: string }> {
  const [actor, role] = ownerKey.split(':')
  if (
    !uuid.safeParse(actor).success ||
    !uuid.safeParse(requestId).success ||
    ownerKey !== actor + ':' + role ||
    (role !== 'CLUB' && role !== 'COACH')
  )
    throw new MotiSaveError('Verifică rolul și contul.')
  const offer = payload(input, role === 'CLUB')
  const session = await supabase.auth.getSession()
  if (session.error || session.data.session?.user.id !== actor)
    throw new MotiSaveError('Contul s-a schimbat. Reia conversația.')
  async function submit(prepare = false) {
    try {
      const { data, error } = await supabase
        .rpc('moti_create_offer', {
          p_actor: actor,
          p_role: role,
          p_request: requestId,
          p_offer: offer,
          p_prepare: prepare,
        })
        .abortSignal(AbortSignal.timeout(20000))
      if (error) {
        if (error.message === 'MOTI_EXPIRED')
          throw new MotiSaveError(
            'Cererea a expirat. Verifică lista ofertelor înainte de a începe alta.',
          )
        if (error.message === 'MOTI_CHANGED')
          throw new MotiSaveError('Cererea a fost deja folosită. Verifică lista ofertelor.', true)
        if (error.code === '42501' || error.code === 'P0002')
          throw new MotiSaveError('Contul nu poate crea această ofertă.')
        if (/^(22|23|P0)/.test(error.code))
          throw new MotiSaveError(refusals[error.message] ?? invalid().message)
        throw unknownResult()
      }
      if (!data || !uuid.safeParse(data).success) throw unknownResult()
      return data
    } catch (error) {
      if (error instanceof MotiSaveError) throw error
      throw unknownResult()
    }
  }
  if (input.kind === 'camp') {
    const photo = input.hero
    if (!photo || !photo.size || !esteImagine(photo))
      throw new MotiSaveError('Adaugă o poză de copertă.')
    const image = await micsoreazaPoza(photo).catch(() => null)
    if (!image || image.size > 10 * 1024 * 1024 || !TIPURI_POZA.some((type) => type === image.type))
      throw new MotiSaveError('Verifică poza de copertă.')
    const bytes = await crypto.subtle.digest('SHA-256', new Uint8Array(await photo.arrayBuffer()))
    offer.photo = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
    const reservation = await submit(true)
    const path = reservation + '/moti/cover.jpg'
    try {
      const { error } = await supabase.storage
        .from('moti-covers')
        .upload(path, image, { contentType: image.type, upsert: false })
      // An earlier attempt may already have uploaded the exact bound file.
      if (
        error &&
        error.status !== 409 &&
        !['409', 'Duplicate', 'ResourceAlreadyExists'].includes(error.statusCode ?? '')
      )
        throw unknownResult()
    } catch {
      throw unknownResult()
    }
  }
  const id = await submit()
  const section = { camp: 'camps', course: 'courses', activity: 'activities' }[input.kind]
  return { id, path: '/' + role.toLowerCase() + '/' + section + '/' + id + '/edit' }
}
