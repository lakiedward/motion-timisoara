import { expect, test } from 'vitest'

import {
  MESAJ_NU_E_POZA,
  PozaNerecunoscuta,
  asiguraPoza,
  estePozaValida,
  formatPoza,
  mesajEroarePoza,
} from './image-signature'
import { imageFile } from '@/test/image-files'

const text = (name: string, type: string) => new File(['nu sunt o poza, doar text'], name, { type })

test.each([
  ['image/jpeg', 'jpeg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
] as const)('a real %s is recognised from its first bytes', async (type, format) => {
  const file = imageFile('poza', type)
  expect(await formatPoza(file)).toBe(format)
  expect(await estePozaValida(file)).toBe(true)
})

test('HEIC and AVIF headers are recognised as photos', async () => {
  const heic = new File(
    [new Uint8Array([0, 0, 0, 24, ...Array.from('ftypheic', (c) => c.charCodeAt(0))])],
    'a.heic',
    { type: 'image/heic' },
  )
  const avif = new File(
    [new Uint8Array([0, 0, 0, 24, ...Array.from('ftypavif', (c) => c.charCodeAt(0))])],
    'a.avif',
    { type: 'image/avif' },
  )
  expect(await formatPoza(heic)).toBe('heif')
  expect(await formatPoza(avif)).toBe('heif')
})

test.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])(
  'a text file that claims to be %s is refused with a clear Romanian message',
  async (type) => {
    const file = text('notite.jpg', type)
    expect(await estePozaValida(file)).toBe(false)
    await expect(asiguraPoza(file)).rejects.toThrow(PozaNerecunoscuta)
    await expect(asiguraPoza(file)).rejects.toThrow(MESAJ_NU_E_POZA)
  },
)

test('an empty file that claims to be a JPEG is refused', async () => {
  expect(await estePozaValida(new File([], 'gol.jpg', { type: 'image/jpeg' }))).toBe(false)
})

test('a real PNG saved with a .jpg name is still accepted', async () => {
  const png = new File([await imageFile('x', 'image/png').arrayBuffer()], 'poza.jpg', {
    type: 'image/jpeg',
  })
  expect(await estePozaValida(png)).toBe(true)
})

test.each(['image/heic', 'image/heif', 'image/svg+xml', 'image/bmp'])(
  '%s files are not checked here and keep the previous behaviour',
  async (type) => {
    expect(await estePozaValida(text('poza', type))).toBe(true)
  },
)

test('only the photo error becomes the message shown to people', () => {
  expect(mesajEroarePoza(new PozaNerecunoscuta(), 'implicit')).toBe(MESAJ_NU_E_POZA)
  expect(mesajEroarePoza(new Error('network'), 'implicit')).toBe('implicit')
})
