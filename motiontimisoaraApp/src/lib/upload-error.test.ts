import { expect, test } from 'vitest'

import { motivUrcareEsuata } from './upload-error'

test.each([
  [{ statusCode: '413', message: 'Payload too large' }, 'Poza e prea mare'],
  [{ message: 'The object exceeded the maximum allowed size' }, 'Poza e prea mare'],
  [
    { statusCode: '415', message: 'mime type image/heic is not supported' },
    'Formatul pozei nu e acceptat',
  ],
  [
    { code: '23514', hint: 'gallery_full', message: 'Galeria are deja 12 poze' },
    'Galeria are deja 12 poze',
  ],
  [new Error('Poza trebuie să fie o imagine.'), 'Poza trebuie să fie o imagine.'],
  [new Error('Failed to fetch'), 'Nu am putut urca poza'],
  [null, 'Nu am putut urca poza'],
])('%o → %s', (eroare, inceput) => {
  expect(motivUrcareEsuata(eroare).startsWith(inceput)).toBe(true)
})
