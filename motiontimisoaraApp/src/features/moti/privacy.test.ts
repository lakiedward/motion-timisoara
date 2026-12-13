import { describe, expect, test } from 'vitest'

import { looksSensitive } from '../../../../supabase/functions/_shared/moti/privacy'

describe('looksSensitive', () => {
  test.each([
    'CNP-ul copilului e 5120315123456',
    'sunați-mă la 0722 123 456',
    'numărul meu e +40 722123456',
    'trimite pe ana.pop@exemplu.ro',
    'contul RO49 AAAA 1B31 0075 9384 0000',
    'cardul 4111 1111 1111 1111 a fost refuzat',
    'copilul meu Andrei nu apare la prezență',
    'fiica mea Ioana s-a înscris',
  ])('refuses %s', (text) => {
    expect(looksSensitive(text)).toBe(true)
  })

  test.each([
    'Unde pun piscina nouă?',
    'cum adaug un curs nou',
    'unde vad copiii inscrisi la tabara',
    'cum marchez prezenta cu codul de la intrare',
    'cursul de la 17:00 are 12 locuri',
    'pretul e 150 lei pe luna',
    'copilul nu apare la prezenta',
  ])('accepts %s', (text) => {
    expect(looksSensitive(text)).toBe(false)
  })
})
