import { describe, expect, it } from 'vitest'
import { confirmText, help, interpret, unsafeOffer, review } from './dialogue'
const camp =
  'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei'
const course =
  'Creează un curs de înot „Delfinii”, la Sala Mare, joi 17:00-18:00, 12 locuri, 50 lei, descriere: Lecții în apă'
const activity =
  'Vreau o activitate de o zi „Delfinii”, înot, la Sala Mare, 10.08.2030, 17:00–18:00, 12 locuri, 50 lei, descriere: Lecții în apă'
describe.each([false, true])('club=%s', (club) => {
  it.each([camp, course, activity])('reads %s', (text) => {
    expect(help(text, false)).toBe(false)
    expect(unsafeOffer(text)).toBe(false)
    const next = interpret(text, {}, club)
    expect(next.data).toMatchObject({
      name: 'Delfinii',
      location: 'Sala Mare',
      capacity: text === camp ? 20 : 12,
      price: text === camp ? 500 : 50,
    })
    if (text === camp) {
      expect(next.waiting).toBe('hero')
      const photo = new File(['image'], 'cover.jpg', { type: 'image/jpeg' })
      const summary = review({ ...next.data, hero: photo }, club)
      expect(summary.text).toContain('publică')
      expect(summary.text).toContain('10.08.2030 – 15.08.2030')
      expect(summary.ready).toMatchObject({
        ageFrom: 0,
        ageTo: 17,
        adultPrice: 500,
        startDate: '2030-08-10',
        endDate: '2030-08-15',
      })
    } else {
      const result = club ? interpret('Antrenor: Alex Test', next.data, true) : next
      expect(result.ready).toMatchObject({
        kind: text === course ? 'course' : 'activity',
        sport: 'înot',
        startTime: '17:00',
        endTime: '18:00',
        description: 'Lecții în apă',
      })
      expect(interpret('Schimbă prețul la 15,50 lei', result.data, club).ready).toMatchObject({
        price: 15.5,
        capacity: 12,
      })
    }
  })
})
it.each(['creează', 'creeaza', 'Creează-l', 'creeaza-l', 'Creeaz-o', 'creează-o!'])(
  'accepts %s',
  (s) => expect(confirmText(s)).toBe(true),
)
it.each(['nu crea', 'creează?', 'creeaz-o cu 12 locuri', 'da', 'cum creez un curs?'])(
  'rejects %s',
  (s) => expect(confirmText(s)).toBe(false),
)
it.each(['Cum creez un curs?', 'Unde adaug o tabără?', 'Pot crea o activitate?'])('help %s', (s) =>
  expect(help(s, false)).toBe(true),
)
it.each(['Descriere: Maria are diabet', 'Curs 0722123456', 'test@example.org'])('private %s', (s) =>
  expect(unsafeOffer(s)).toBe(true),
)
it('builds a course over separate replies without repeating questions', () => {
  let step = interpret('Vreau un curs de înot', {}, false)
  for (const message of [
    'Delfinii',
    'Sala Mare',
    'Lecții în apă',
    'joi',
    '17:00-18:00',
    '12',
    '50',
  ]) {
    expect(unsafeOffer(message), message).toBe(false)
    step = interpret(message, step.data, false, step.waiting)
  }
  expect(step.ready).toMatchObject({
    name: 'Delfinii',
    location: 'Sala Mare',
    weekday: 4,
    price: 50,
    capacity: 12,
  })
})
it.each([
  '-3 locuri',
  '-20 lei',
  '10-15 locuri',
  '0 locuri',
  '50 sau 80 lei',
  '30 euro',
  'nu crea',
  '21:00–12:00',
])('invalidates summary for %s', (s) => {
  const data = interpret(course, {}, false).data
  expect(interpret(s, data, false).ready).toBeUndefined()
})
it('preserves prose including commas without changing the course details', () => {
  const prior = interpret(course, {}, false).data
  expect(
    interpret('Descriere: Tenis, joi la Sala Nouă, „Rachete”', prior, false).ready,
  ).toMatchObject({
    name: 'Delfinii',
    sport: 'înot',
    location: 'Sala Mare',
    description: 'Tenis, joi la Sala Nouă, „Rachete”',
  })
  expect(
    interpret('Regulament: Fără telefoane, fără căști.', interpret(camp, {}, false).data, false)
      .data.rules,
  ).toBe('Fără telefoane, fără căști.')
})
it.each([false, true])('isolates free text and adult price for club=%s', (club) => {
  const hero = new File(['photo'], 'camp.jpg', { type: 'image/jpeg' })
  const prev = { ...interpret(camp, {}, club).data, hero }
  const description = 'Transport gratis; 2 locuri.\nEchipament 100 lei'
  const next = interpret('Descrierea este ' + description, prev, club)
  expect(next.ready).toMatchObject({ description, capacity: 20, price: 500, adultPrice: 500 })
  const adult = interpret('Adulți gratis', next.data, club)
  expect(adult.ready).toMatchObject({ price: 500, adultPrice: 0 })
  expect(interpret('Copii 300 lei', adult.data, club).ready).toMatchObject({
    price: 300,
    adultPrice: 0,
  })
  expect(interpret('Adulți 120 lei', adult.data, club).ready).toMatchObject({
    price: 500,
    adultPrice: 120,
  })
  expect(interpret('12,5 locuri', prev, club).ready).toBeUndefined()
  expect(interpret(camp.replace('500 lei', '1 200 lei'), { hero }, club).ready).toBeUndefined()
})
it('accepts description starting with Fără when waiting for description and keeps refusals', () => {
  const withoutDesc = interpret(
    'Creează un curs de înot „Delfinii”, la Sala Mare, joi 17:00-18:00, 12 locuri, 50 lei',
    {},
    false,
  )
  expect(withoutDesc.waiting).toBe('description')
  const accepted = interpret(
    'Fără telefoane, echipament propriu.',
    withoutDesc.data,
    false,
    withoutDesc.waiting,
  )
  expect(accepted.ready?.description).toBe('Fără telefoane, echipament propriu.')
  expect(
    interpret('Fără modificări', withoutDesc.data, false, withoutDesc.waiting).ready,
  ).toBeUndefined()
  expect(interpret('Nu', withoutDesc.data, false, withoutDesc.waiting).ready).toBeUndefined()
})
it('formats decimal prices with Romanian comma in summaries', () => {
  const base = interpret(course, {}, false).data
  const updated = interpret('Preț: 29,90 lei', base, false)
  expect(updated.text).toContain('29,90 lei')
  expect(updated.text).not.toContain('29.9 lei')
  const hero = new File(['photo'], 'camp.jpg', { type: 'image/jpeg' })
  const campStep = interpret('Preț: 29,90 lei', { ...interpret(camp, {}, false).data, hero }, false)
  expect(campStep.text).toContain('copii 29,90 lei')
  expect(campStep.text).toContain('adulți 29,90 lei')
  expect(campStep.text).toContain('Scrie „Creează și publică” sau „Anulează”.')
})
