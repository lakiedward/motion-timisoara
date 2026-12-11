import { beforeEach, expect, test, vi } from 'vitest'

import { savePhotoToUploadLink } from '@/api/photo-upload-links'
import { MESAJ_NU_E_POZA, PozaNerecunoscuta } from '@/lib/image-signature'
import { addGalleryPhotos, uploadErrorText } from './upload'

const writes = vi.hoisted(() => ({ calls: [] as string[] }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: async () => {
          writes.calls.push('upload')
          return { error: null }
        },
        remove: async () => {
          writes.calls.push('remove')
          return { data: [], error: null }
        },
      }),
    },
    rpc: async () => {
      writes.calls.push('rpc')
      return { data: null, error: null }
    },
    from: () => {
      writes.calls.push('table')
      return {}
    },
  },
}))

const LINK = '44444444-4444-4444-8444-444444444444'
const TARGET = '22222222-2222-4222-8222-222222222222'

function textNamedJpg(name = 'fals.jpg') {
  return new File(['doar text, nu e poză'], name, { type: 'image/jpeg' })
}

beforeEach(() => {
  writes.calls = []
})

test.each(['course_hero', 'club_hero', 'club_logo', 'profile_photo'] as const)(
  '%s: a text file named .jpg is refused before any write, so the link is not consumed',
  async (place) => {
    const error = await savePhotoToUploadLink(
      { id: LINK, place, targetId: TARGET },
      textNamedJpg(),
    ).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PozaNerecunoscuta)
    expect(uploadErrorText(error)).toBe(MESAJ_NU_E_POZA)
    expect(writes.calls).toEqual([])
  },
)

test('gallery: a text file named .jpg is refused with the message, nothing is written', async () => {
  const onClosed = vi.fn()

  const result = await addGalleryPhotos(
    { id: LINK, place: 'camp_gallery', targetId: TARGET },
    [textNamedJpg('fals.jpg'), textNamedJpg('alt.jpg')],
    3,
    onClosed,
  )

  expect(result).toEqual({
    adaugate: 0,
    refuzate: [`fals.jpg: ${MESAJ_NU_E_POZA}`, `alt.jpg: ${MESAJ_NU_E_POZA}`],
  })
  expect(writes.calls).toEqual([])
  expect(onClosed).not.toHaveBeenCalled()
})
