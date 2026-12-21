import { readFields } from '../../../../../supabase/functions/_shared/moti-agent/request/fields'
import type { MotiOfferInput } from '@/api/moti-save'
import { weekdayLabel } from '@/lib/course-program/recurrence'
import { sport } from '../../../../../supabase/functions/_shared/moti-agent/request/neutral'
import { stopReason } from '../../../../../supabase/functions/_shared/moti-agent/offer-guard'
import { looksSensitive } from '../../../../../supabase/functions/_shared/moti/privacy'
import { formatRon, ronToBani } from '@/lib/money'
import {
  confirmReplyFor,
  isConfirmOrCancelQuestion,
  isStrictCancel,
  isStrictConfirm,
} from '../../../../../supabase/functions/_shared/moti-agent/chat-intents'
import { KIND_LABEL } from './offer-text'

export { confirmReplyFor, isConfirmOrCancelQuestion, isStrictCancel, isStrictConfirm }

export type Details = Partial<MotiOfferInput>
export type Field = keyof Details
export type Step = { data: Details; text: string; waiting?: Field; ready?: MotiOfferInput }
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const days = ['luni', 'marti', 'miercuri', 'joi', 'vineri', 'sambata', 'duminica']
export const confirmText = (q: string) => /^creeaz(?:a|a?[- ](?:l|o))[.!]?$/.test(fold(q))
export const publishText = (q: string) => /^creeaza si publica[.!]?$/.test(fold(q))
export const cancelText = (q: string) =>
  isStrictCancel(q) ||
  /^(?:anuleaza|renunt|stop|nu (?:o |il |l )?(?:mai )?(?:salva|crea|publica)|sterge ciorna)[.!]?$/.test(
    fold(q),
  )
export function help(text: string, editing: boolean) {
  const q = fold(text)
  if (
    /^(?:cum|unde|cand|ce|de ce|cat|care|pot|se poate|imi explici|arata-mi|vreau sa stiu|ajutor)\b/.test(
      q,
    )
  )
    return true
  if (
    q.endsWith('?') ||
    /^(?:vreau|as vrea) sa (?:modific|sterg|editez|anulez|public|gasesc|vad)\b/.test(q)
  )
    return true
  if (editing) return false
  return !/^(?:te rog[, ]+)?(?:cree\w*|creaza|adauga|vreau|as vrea|fa|fac|organizez|porneste|deschide)\b.*\b(?:curs\w*|activitat\w*|tabar\w*|oferta|atelier)\b|^(?:curs|activitate|tabara)\b/.test(
    q,
  )
}
export function privateMessage(message: string) {
  return (
    looksSensitive(message) ||
    /\b(?:hiv|diabet\w*|astm\w*|autism\w*|alergi\w*|diagnostic\w*|bolnav\w*|cnp|parola|iban)\b/.test(
      fold(message),
    )
  )
}
export function unsafeOffer(message: string) {
  // An explicitly selected coach is resolved against the club roster, never sent to a model.
  const checked = message.replace(/\bantrenor(?:ul)?\s*[:=]\s*[\p{L} -]+(?=[,;\n]|$)/giu, '')
  return privateMessage(message) || Boolean(stopReason(checked.replace(/\n/g, ', ')))
}
function iso(raw: string) {
  const parts = raw.split(/[-./]/)
  if (parts[0].length !== 4) parts.reverse()
  const date = parts.map((p) => p.padStart(2, '0')).join('-')
  const value = new Date(date + 'T00:00:00Z')
  return Number.isFinite(+value) && value.toISOString().startsWith(date) ? date : undefined
}
const range =
  /\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(?:-|–|pana la|la|si)\s*([01]?\d|2[0-3])(?::([0-5]\d))?\b/
const clock = (h: string, m = '00') => h.padStart(2, '0') + ':' + m
const displayDate = (date: string) => date.split('-').reverse().join('.')
const displayLei = (value: number) =>
  Number.isInteger(value) ? value + ' lei' : formatRon(ronToBani(value))
const datePattern = /\b(?:\d{4}-\d\d-\d\d|\d{1,2}[./-]\d{1,2}[./-]\d{4})\b/g
const title = /[„“"«]([^"”»“]+)[”"»“]/
const kinds = {
  camp: /\btabara\b/,
  course: /\bcurs(?:ul)?\b/,
  activity: /\b(?:activitatea?|atelier)\b/,
} as const
const fields = {
  name: 'nume(?:le)?|titlu(?:l)?|numit[ae]?|se cheama',
  location: 'locati[ae]|locul|sala este',
  coach: 'antrenor(?:ul)?',

  sport: 'sport(?:ul)?',
}
function readLabel(s: string, key: keyof typeof fields) {
  const m = new RegExp('\\b(?:' + fields[key] + ')\\s*(?::|=|\\b(?:este|e|in)\\b|\\s)\\s*').exec(
    fold(s),
  )
  return m
    ? s
        .slice(m.index + m[0].length)
        .split(/[,;\n]/)[0]
        .trim()
    : undefined
}
export function interpret(message: string, prev: Details, club: boolean, waiting?: Field): Step {
  const data = { ...prev }
  const issue = (text: string): Step => ({ data: prev, text, waiting })
  const source = message.trim().normalize('NFC')
  const plain = fold(source)
  const label =
    /\b(descrierea?|regulament(?:ul)?)(?:\s*[:=]\s*|\s+(?:(?:este|e|in|în)\s+)?|$)/iu.exec(
      source.replace(title, (m) => ' '.repeat(m.length)),
    )
  if (
    waiting === 'description' &&
    !label &&
    !/^(?:nu\b|fara(?:[.!]?$|\s+(?:modific\w*|schimb\w*)\b))/.test(plain) &&
    !/^(?:schimb|modific|corect|pret|locuri|ora|sport|antrenor|titlu|nume|locatie)/.test(plain)
  )
    return review({ ...prev, description: source }, club)
  if (/^(nu|fara)\b/.test(plain))
    return issue('Nu am schimbat oferta. Scrie valoarea nouă sau „anulează”.')
  if (label) {
    const key = /^d/i.test(label[1]) ? 'description' : 'rules'
    const value = source.slice(label.index + label[0].length).trim()
    if (!value) return issue('Scrie textul complet după denumirea câmpului.')
    data[key] = value
    if (!source.slice(0, label.index).trim()) return review(data, club)
  }
  const structured = label ? source.slice(0, label.index) : source
  const q = fold(structured.replace(title, ' '))
  if (
    /\b(?:aproximativ|vreo|circa|sau|poate|cam|euro?|usd|avans|pachete?|cash|numerar)\b|[%€$]/.test(
      q,
    )
  )
    return issue('Pentru o singură ofertă scrie valori exacte, în lei, fără avans sau pachete.')
  const types = (Object.keys(kinds) as Array<keyof typeof kinds>).filter((k) => kinds[k].test(q))
  if (types.length > 1) return issue('Ce creăm mai întâi? Alege curs, activitate sau tabără.')
  if (types[0] && data.kind && types[0] !== data.kind)
    return issue('Anulează întâi oferta curentă pentru a începe una de alt tip.')
  if (types[0]) data.kind = types[0]
  const before = JSON.stringify(data)
  const parsed = readFields(structured)
  const named =
    structured.match(title)?.[1]?.trim() ||
    (parsed.name && structured.slice(parsed.name.start, parsed.name.end)) ||
    readLabel(structured, 'name')
  if (named) data.name = named
  const place =
    readLabel(structured, 'location') ??
    structured.match(
      /\bla\s+((?:sala|bazin\w*|arena|teren\w*|complex\w*|parc\w*|stadion\w*|baza|centrul|clubul|hotel\w*|pensiunea)\s+[^,;\n]+?)(?=,|;|\n|$|\s+(?:cu|pe|din|luni|marți|miercuri|joi|vineri|la ora|\d+ locuri)\b)/iu,
    )?.[1]
  if (place) data.location = place.trim()
  else if (
    parsed.location &&
    !/^\d/.test(structured.slice(parsed.location.start, parsed.location.end))
  )
    data.location = structured.slice(parsed.location.start, parsed.location.end)
  for (const key of ['coach', 'sport'] as const) {
    const value = readLabel(structured, key)
    if (value) data[key] = value
  }
  if (data.kind !== 'camp') {
    const match = new RegExp('\\b' + sport + '\\b').exec(
      fold(structured.replace(title, (m) => ' '.repeat(m.length))),
    )
    if (match && !readLabel(structured, 'sport'))
      data.sport = structured.slice(match.index, match.index + match[0].length)
  }
  const dates = q.match(datePattern) ?? []
  if (dates.length > 2 || dates.some((d) => !iso(d)))
    return issue('Scrie date valide, de exemplu 21.08.2030.')
  if (dates.length === 2 && data.kind === 'activity')
    return issue('Activitatea are o singură dată. În ce zi are loc?')
  if (dates[0]) {
    if (
      dates.length === 1 &&
      (waiting === 'endDate' || /\b(sfarsit|final|pana|termin\w*)\b/.test(q))
    )
      data.endDate = iso(dates[0])
    else data.startDate = iso(dates[0])
    if (dates[1]) data.endDate = iso(dates[1])
  }
  const day = days.filter((d) => new RegExp('\\b' + d + '\\b').test(q))
  if (day.length > 1) return issue('Pot pregăti un singur interval pe săptămână. Alege o zi.')
  if (day.length) data.weekday = days.indexOf(day[0]) + 1
  const ages = q.match(/\b(\d{1,2})\s*[-–]\s*(\d{1,2})\s*ani\b/)
  if (ages) {
    data.ageFrom = +ages[1]
    data.ageTo = +ages[2]
  }
  const rest = q.replace(datePattern, ' ').replace(ages?.[0] ?? '', '')
  if (
    /(?:^|\s)-\s*\d+(?:[,.]\d+)?\s*(?:lei|ron|locuri)|\d+[.,]\d{3,}\s*(?:lei|ron)|\d+\s+(?:si|pana la|la)\s+\d+\s*(?:lei|ron|locuri)/.test(
      rest,
    )
  )
    return issue('Scrie un număr de locuri și un preț exact, de exemplu 12 locuri, 50 lei.')
  if (data.kind === 'course' && dates.length)
    return issue(
      'Pentru curs pot seta doar o zi săptămânală și orele. Scrie ziua, fără date de calendar.',
    )
  const times = rest.match(range)
  if (times && data.kind === 'camp')
    return issue('Pentru tabără scrie datele de început și sfârșit, fără ore.')
  if (times) {
    data.startTime = clock(times[1], times[2])
    data.endTime = clock(times[3], times[4])
  } else if (data.kind !== 'camp') {
    const single = rest.match(
      /\b(?:ora |la |incepe |termin[a] |pana la )?([01]?\d|2[0-3]):([0-5]\d)\b/,
    )
    if (single) {
      if (/termin|pana/.test(rest) || waiting === 'endTime')
        data.endTime = clock(single[1], single[2])
      else data.startTime = clock(single[1], single[2])
    }
  }
  // Reject partial matches before either the unit or the prefix parser can use them.
  const numbers = rest.replace(/\b\d{1,2}:\d{2}\b/g, ' ')
  if (/\d(?:\s+[.,]\s*|[.,]\s+)\d/.test(numbers))
    return issue('Scrie suma fără spații lângă separatorul zecimal, de exemplu 29,90 lei.')
  if (
    /\b\d+\s+\d+\b(?!:)|\b\d+\s*[.,]\s*\d+\s*(?:de\s+)?(?:locuri|participanti|persoane)\b|\b(?:locuri\w*|capacitate\w*)\s*(?:la|:|=|in)?\s*\d+\s*[.,]\s*\d/.test(
      numbers,
    )
  )
    return issue(
      'Scrie locurile ca număr întreg și sumele fără spații între cifre, de exemplu 12 locuri, 1200 lei.',
    )
  const seats = [
    ...rest.matchAll(/(?<![-\d.,])\b(\d+)\s*(?:de )?(?:locuri|participanti|persoane)\b/g),
  ]
  const amounts = [...rest.matchAll(/(?<![-\d.,])\b(\d+(?:[.,]\d{1,2})?)\s*(?:de )?(?:lei|ron)\b/g)]
  if (seats.length > 1 || amounts.length > 1 || /\d\s*[-–]\s*\d+\s*(?:lei|locuri)/.test(rest))
    return issue('Scrie o singură valoare pentru fiecare câmp.')
  const count =
    seats[0]?.[1] ?? rest.match(/\b(?:capacitate\w*|locuri\w*)\s*(?:la|:|=|in)?\s*(\d+)\b/)?.[1]
  if (count) data.capacity = +count
  const amount =
    amounts[0]?.[1] ??
    rest.match(/\bpret\w*\s*(?:la|:|=|in)?\s*(\d+(?:[.,]\d{1,2})?)(?![\d.,])/)?.[1]
  const free = rest.match(/\b(?:gratis|gratuit\w*)\b/g) ?? []
  const adults = /\badult\w*/.test(rest)
  if ((free.length && amount) || free.length > 1 || (adults && /\bcopii\w*/.test(rest)))
    return issue(
      'Scrie separat tariful copiilor și pe cel al adulților, câte un mesaj pentru fiecare.',
    )
  if (amount || free.length) {
    const value = amount ? Number(amount.replace(',', '.')) : 0
    if (adults) data.adultPrice = value
    else data.price = value
  }
  if (
    before === JSON.stringify(data) &&
    !types.length &&
    !named &&
    !label &&
    !(['coach', 'sport', 'location'] as const).some((k) => readLabel(structured, k)) &&
    !amount &&
    !free.length &&
    !count &&
    !times &&
    !dates.length &&
    !day.length
  ) {
    if (waiting === 'price' && /^\d+([.,]\d{1,2})?$/.test(q))
      data.price = Number(q.replace(',', '.'))
    else if (waiting === 'capacity' && /^\d+$/.test(q)) data.capacity = Number(q)
    else if (
      waiting &&
      ['name', 'description', 'sport', 'location', 'coach'].includes(waiting) &&
      !/[\d:?!]|^(?:da|nu|ok|schimb|modific|cree|salve)/.test(q)
    ) {
      if (waiting === 'name') data.name = source
      if (waiting === 'description') data.description = source
      if (waiting === 'sport') data.sport = source
      if (waiting === 'location') data.location = source
      if (waiting === 'coach') data.coach = source
    } else
      return issue('Nu am înțeles modificarea. Scrie câmpul și valoarea, de exemplu „12 locuri”.')
  }
  return review(data, club)
}
export function review(data: Details, club: boolean): Step {
  const ask = (waiting: Field, text: string): Step => ({ data, waiting, text })
  const {
    kind,
    name,
    location,
    capacity,
    price,
    sport,
    coach,
    startTime,
    endTime,
    startDate,
    endDate,
    weekday,
    hero,
    description,
    rules,
  } = data
  if (!kind) return ask('kind', 'Ce vrei să creezi? Un curs, o activitate de o zi sau o tabără?')
  if (!name || name.length < 3 || name.length > 120)
    return ask('name', 'Ce titlu îi dăm? Scrie între 3 și 120 de caractere.')
  if (!location) return ask('location', 'Unde are loc? Scrie numele locației.')
  const lines = [KIND_LABEL[kind] + ' „' + name + '” · ' + location]
  if (kind !== 'camp') {
    if (rules || data.adultPrice !== undefined || data.ageFrom !== undefined)
      return {
        data: {
          ...data,
          rules: undefined,
          adultPrice: undefined,
          ageFrom: undefined,
          ageTo: undefined,
        },
        text: 'Regulamentul și prețurile pe vârste sunt disponibile doar pentru tabără. Scrie din nou detaliul dorit.',
      }
    if (!sport) return ask('sport', 'Ce sport se practică?')
    if (club && !coach)
      return ask(
        'coach',
        'Cine este antrenorul? Scrie numele din club, de exemplu „Antrenor: Luca”.',
      )
    if (!description)
      return ask('description', 'Ce descriere va apărea pe pagină? Evită datele personale.')
    lines.push([sport, club ? coach : null].filter(Boolean).join(' · '))
  }
  if (kind !== 'course' && !startDate)
    return ask(
      'startDate',
      kind === 'camp'
        ? 'În ce perioadă? Scrie cele două date în format zi.lună.an.'
        : 'În ce dată? Scrie zi.lună.an.',
    )
  if (kind === 'camp') {
    if (!endDate || endDate < startDate!)
      return ask('endDate', 'Când se termină tabăra? Scrie zi.lună.an.')
    lines.push(displayDate(startDate!) + ' – ' + displayDate(endDate))
  } else {
    if (kind === 'course' && !weekday)
      return ask('weekday', 'În ce zi a săptămânii se ține cursul?')
    if (!startTime) return ask('startTime', 'Între ce ore? De exemplu, 17:00–18:00.')
    if (!endTime || endTime <= startTime)
      return ask('endTime', 'La ce oră se termină? Scrie o oră după ' + startTime + '.')
    lines.push(
      (kind === 'course' ? weekdayLabel(weekday!) : displayDate(startDate!)) +
        ' · ' +
        startTime +
        '–' +
        endTime,
    )
  }
  if (!capacity || capacity > 2147483647 || !Number.isSafeInteger(capacity) || capacity < 1)
    return ask('capacity', 'Câte locuri sunt disponibile?')
  if (price === undefined || !Number.isFinite(price) || price < 0)
    return ask(
      'price',
      kind === 'course' ? 'Cât costă o ședință în lei?' : 'Cât costă participarea în lei?',
    )
  lines.push(
    capacity +
      ' locuri · ' +
      (kind === 'camp' ? 'copii ' : '') +
      displayLei(price) +
      (kind === 'course' ? ' pe ședință' : ''),
  )
  if (description) lines.push(description)
  if (rules) lines.push('Regulament: ' + rules)
  const ready: MotiOfferInput = {
    name,
    kind,
    location,
    capacity,
    price,
    ...(description ? { description } : {}),
    ...(rules ? { rules } : {}),
  }
  if (kind !== 'course') ready.startDate = startDate
  if (kind === 'course') ready.weekday = weekday
  if (kind !== 'camp') {
    ready.sport = sport
    ready.startTime = startTime
    ready.endTime = endTime
    if (club) ready.coach = coach
  }
  if (kind === 'camp') {
    if (!hero || !hero.size || !/^image\/(jpeg|png|webp)$/i.test(hero.type))
      return ask(
        'hero',
        'Adaugă poza de copertă din pictograma de jos.\nCoperta va fi publică: folosește o poză cu drept de publicare, fără copii identificabili. Pozele nefolosite fără rezervare pot fi șterse zilnic după peste 25 h; coperțile asociate rămân.',
      )
    ready.hero = hero
    ready.endDate = endDate
    ready.ageFrom = data.ageFrom ?? 0
    ready.ageTo = data.ageTo ?? 17
    ready.adultPrice = data.adultPrice ?? price
    if (ready.ageFrom > ready.ageTo || ready.ageTo > 25)
      return ask('ageFrom', 'Ce interval de vârstă se aplică? De exemplu, 7–14 ani.')
    lines.push(
      ready.ageFrom +
        '–' +
        ready.ageTo +
        ' ani · adulți ' +
        displayLei(ready.adultPrice) +
        ' · fără avans · card',
      'Tabăra devine publică imediat după salvare. Verifică detaliile și poza. Scrie „Creează și publică” sau „Anulează”.',
    )
  } else
    lines.push('Ciornă inactivă. Oferta nu este publicată. Adaugă o poză înainte de publicare.')
  return { data, text: lines.join('\n'), ready }
}
