import { beforeEach, expect, test, vi } from 'vitest'

import { OLD_FILE_LEFT, SavePhotoError, savePhotoToUploadLink } from './photo-upload-links'

const state = vi.hoisted(() => ({
  uploaded: [] as Array<{ bucket: string; path: string }>,
  removed: [] as Array<{ bucket: string; paths: string[] }>,
  removeFails: false,
  uploadError: null as unknown,
  rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
  rpcResult: { data: null, error: null } as { data: unknown; error: unknown },
}))

vi.mock('@/lib/media', () => ({
  esteImagine: (f: File) => f.type.startsWith('image/'),
  micsoreazaPoza: async () => new Blob(['small']),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string) => {
          if (state.uploadError) return { error: state.uploadError }
          state.uploaded.push({ bucket, path })
          return { error: null }
        },
        remove: async (paths: string[]) => {
          state.removed.push({ bucket, paths })
          return state.removeFails ? { data: [], error: { message: 'down' } } : { data: paths, error: null }
        },
      }),
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpc.push({ name, args })
      return state.rpcResult
    },
  },
}))

const TARGET = '22222222-2222-4222-8222-222222222222'
const LINK = '44444444-4444-4444-8444-444444444444'
const photo = new File(['x'], 'a.jpg', { type: 'image/jpeg' })

beforeEach(() => {
  state.uploaded = []
  state.removed = []
  state.rpc = []
  state.removeFails = false
  state.uploadError = null
  state.rpcResult = { data: null, error: null }
})

test('a hero is saved and the link consumed in one database call, then the old file goes', async () => {
  state.rpcResult = { data: { photoId: null, oldPath: `${TARGET}/hero/old.jpg`, used: true }, error: null }
  const saved = await savePhotoToUploadLink({ id: LINK, place: 'camp_hero', targetId: TARGET }, photo)
  expect(state.uploaded).toHaveLength(1)
  expect(state.uploaded[0].bucket).toBe('camp-photos')
  expect(state.uploaded[0].path).toMatch(new RegExp(`^${TARGET}/hero/[0-9a-f-]{36}\\.jpg$`))
  expect(state.rpc).toEqual([
    {
      name: 'save_photo_upload',
      args: { p_link_id: LINK, p_storage_path: saved.path, p_consent: false, p_finish: true },
    },
  ])
  expect(state.removed).toEqual([{ bucket: 'camp-photos', paths: [`${TARGET}/hero/old.jpg`] }])
  expect(saved.linkUsed).toBe(true)
})

test('a gallery photo keeps the link open unless it is the last one', async () => {
  state.rpcResult = { data: { photoId: 'p1', oldPath: null, used: false }, error: null }
  const link = { id: LINK, place: 'course_gallery' as const, targetId: TARGET }
  const saved = await savePhotoToUploadLink(link, photo, { consent: true })
  expect(state.uploaded[0].path).toMatch(new RegExp(`^${TARGET}/gallery/`))
  expect(state.rpc[0].args).toMatchObject({ p_consent: true, p_finish: false })
  expect(saved).toMatchObject({ photoId: 'p1', linkUsed: false })
  await savePhotoToUploadLink(link, photo, { consent: true, finish: true })
  expect(state.rpc[1].args).toMatchObject({ p_finish: true })
  expect(state.removed).toEqual([])
})

test('the profile photo and the club logo go to their own folders', async () => {
  state.rpcResult = { data: { used: true }, error: null }
  await savePhotoToUploadLink({ id: LINK, place: 'profile_photo', targetId: TARGET }, photo)
  await savePhotoToUploadLink({ id: LINK, place: 'club_logo', targetId: TARGET }, photo)
  expect(state.uploaded[0].bucket).toBe('coach-photos')
  expect(state.uploaded[0].path).toMatch(new RegExp(`^${TARGET}/[0-9a-f-]{36}\\.jpg$`))
  expect(state.uploaded[1].bucket).toBe('club-assets')
  expect(state.uploaded[1].path).toMatch(new RegExp(`^${TARGET}/logo/`))
})

test('a refused save removes the new file and keeps the database reason', async () => {
  state.rpcResult = {
    data: null,
    error: { code: 'P0001', hint: 'link_expired', message: 'Linkul a expirat. Cere asistentului unul nou.' },
  }
  const error = await savePhotoToUploadLink({ id: LINK, place: 'course_hero', targetId: TARGET }, photo).catch(
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(SavePhotoError)
  expect((error as SavePhotoError).code).toBe('link_expired')
  expect((error as SavePhotoError).message).toBe('Linkul a expirat. Cere asistentului unul nou.')
  expect(state.removed).toEqual([{ bucket: 'course-photos', paths: [state.uploaded[0].path] }])
})

test('without an answer from the database the new file stays, the save may have gone through', async () => {
  state.rpcResult = { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }
  const error = await savePhotoToUploadLink({ id: LINK, place: 'course_hero', targetId: TARGET }, photo).catch(
    (e: unknown) => e,
  )
  expect((error as SavePhotoError).code).toBe('failed')
  expect(state.removed).toEqual([])
})

test('a file that is not an image is refused before anything is uploaded', async () => {
  const text = new File(['x'], 'a.txt', { type: 'text/plain' })
  await expect(
    savePhotoToUploadLink({ id: LINK, place: 'course_hero', targetId: TARGET }, text),
  ).rejects.toMatchObject({ code: 'not_image' })
  expect(state.uploaded).toEqual([])
})

test('an old file left in Storage is reported, not hidden', async () => {
  state.removeFails = true
  state.rpcResult = { data: { photoId: null, oldPath: `${TARGET}/logo/old.jpg`, used: true }, error: null }
  const saved = await savePhotoToUploadLink({ id: LINK, place: 'club_logo', targetId: TARGET }, photo)
  expect(saved.linkUsed).toBe(true)
  expect(saved.warning).toBe(OLD_FILE_LEFT)
  expect(state.removed).toHaveLength(2)
})

test('Storage refusals keep their reason: too large, wrong type, anything else', async () => {
  const link = { id: LINK, place: 'course_hero' as const, targetId: TARGET }
  const cases: Array<[unknown, string, RegExp]> = [
    [{ message: 'The object exceeded the maximum allowed size', statusCode: '413', status: 400 }, 'too_large', /prea mare/],
    [{ message: 'Payload too large', status: 413 }, 'too_large', /prea mare/],
    [{ message: 'mime type image/heic is not supported', statusCode: '415', error: 'invalid_mime_type' }, 'bad_type', /JPG, PNG sau WebP/],
    [{ message: 'Internal error', statusCode: '500' }, 'failed', /nu a putut fi urcată/],
    [new TypeError('Failed to fetch'), 'failed', /nu a putut fi urcată/],
  ]
  for (const [uploadError, code, message] of cases) {
    state.uploadError = uploadError
    const error = await savePhotoToUploadLink(link, photo).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SavePhotoError)
    expect((error as SavePhotoError).code).toBe(code)
    expect((error as SavePhotoError).message).toMatch(message)
  }
  expect(state.rpc).toEqual([])
})
