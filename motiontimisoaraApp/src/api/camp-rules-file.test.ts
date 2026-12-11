import { beforeEach, expect, test, vi } from 'vitest'

import {
  incarcaRegulamentActivitate,
  incarcaRegulamentCurs,
  incarcaRegulamentFisier,
  stergeRegulamentActivitate,
  stergeRegulamentFisier,
} from './camp-rules-file'
import { MESAJ_NU_E_POZA } from '@/lib/image-signature'
import { imageFile } from '@/test/image-files'

let jurnal: string[] = []
let raspunsuri: Record<string, { data: unknown; error: unknown }> = {}
let raspunsUpload: { error: unknown } = { error: null }

function lant(tabela: string) {
  let verb = 'select'
  const proxy: unknown = new Proxy(() => undefined, {
    get(_t, prop: string) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => unknown) =>
          Promise.resolve(
            resolve(
              raspunsuri[`${tabela}.${verb}`] ?? raspunsuri[tabela] ?? { data: {}, error: null },
            ),
          )
      }
      return () => {
        if (prop === 'update' || prop === 'insert' || prop === 'delete') {
          verb = prop
          jurnal.push(`db.${tabela}.${prop}`)
        } else if (prop === 'select' && verb === 'select') {
          jurnal.push(`db.${tabela}.select`)
        }
        return proxy
      }
    },
  })
  return proxy
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (t: string) => lant(t),
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (cale: string) => ({
          data: { publicUrl: `https://public/${bucket}/${cale}` },
        }),
        upload: async (cale: string) => {
          jurnal.push(`storage.upload ${cale.split('/')[1]}`)
          jurnal.push(`storage.bucket ${bucket}`)
          return raspunsUpload
        },
        remove: async (cai: string[]) => {
          jurnal.push(`storage.remove ${cai.length}`)
          return { error: null }
        },
      }),
    },
  },
}))

const pdf = (nume = 'regulament.pdf', size = 1200) =>
  new File(['x'.repeat(size)], nume, { type: 'application/pdf' })

beforeEach(() => {
  jurnal = []
  raspunsuri = {}
  raspunsUpload = { error: null }
  vi.stubGlobal('crypto', { randomUUID: () => 'uuid-nou' })
})

test('fișierul se urcă înainte să fie pus pe tabără', async () => {
  raspunsuri.camps = { data: { rules_file_storage_path: null }, error: null }
  await incarcaRegulamentFisier('c1', pdf())
  expect(jurnal.indexOf('storage.upload uuid-nou.pdf')).toBeLessThan(
    jurnal.indexOf('db.camps.update'),
  )
})

test('fișierul vechi se scoate abia după ce rândul arată spre cel nou', async () => {
  raspunsuri.camps = { data: { rules_file_storage_path: 'c1/vechi.pdf' }, error: null }
  await incarcaRegulamentFisier('c1', pdf())
  expect(jurnal.lastIndexOf('storage.remove 1')).toBeGreaterThan(jurnal.indexOf('db.camps.update'))
})

test('dacă rândul nu se poate scrie, fișierul urcat nu rămâne orfan', async () => {
  raspunsuri['camps.select'] = { data: { rules_file_storage_path: null }, error: null }
  raspunsuri['camps.update'] = { data: null, error: { message: 'refuzat' } }
  await expect(incarcaRegulamentFisier('c1', pdf())).rejects.toBeTruthy()
  expect(jurnal.indexOf('storage.upload uuid-nou.pdf')).toBeGreaterThanOrEqual(0)
  expect(jurnal.lastIndexOf('storage.remove 1')).toBeGreaterThan(jurnal.indexOf('db.camps.update'))
})

test('un video e refuzat înainte de urcare', async () => {
  const film = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
  await expect(incarcaRegulamentFisier('c1', film)).rejects.toThrow(/PDF, imagine, Word sau Excel/)
  expect(jurnal).toEqual([])
})

test('un fișier peste 10 MB e refuzat înainte de urcare', async () => {
  const mare = new File(['x'], 'mare.pdf', { type: 'application/pdf' })
  Object.defineProperty(mare, 'size', { value: 10 * 1024 * 1024 + 1 })
  await expect(incarcaRegulamentFisier('c1', mare)).rejects.toThrow(/10 MB/)
  expect(jurnal).toEqual([])
})

test('cursul și activitatea folosesc bucketul propriu', async () => {
  raspunsuri.courses = { data: { rules_file_storage_path: null }, error: null }
  await incarcaRegulamentCurs('curs-1', pdf('regulament-curs.pdf'))
  expect(jurnal).toContain('db.courses.update')
  expect(jurnal).toContain('storage.bucket course-rules')

  jurnal = []
  raspunsuri.activities = { data: { rules_file_storage_path: 'a1/vechi.pdf' }, error: null }
  await incarcaRegulamentActivitate('act-1', pdf('regulament-activitate.pdf'))
  expect(jurnal).toContain('db.activities.update')
  expect(jurnal).toContain('storage.bucket activity-rules')
  expect(jurnal.indexOf('storage.remove 1')).toBeGreaterThan(jurnal.indexOf('db.activities.update'))
})

test('ștergerea activității golește rândul înainte de fișier', async () => {
  raspunsuri.activities = { data: { rules_file_storage_path: 'a1/vechi.pdf' }, error: null }
  await stergeRegulamentActivitate('act-1')
  expect(jurnal.indexOf('db.activities.update')).toBeLessThan(jurnal.indexOf('storage.remove 1'))
})

test('ștergerea golește rândul înainte de fișier', async () => {
  raspunsuri.camps = { data: { rules_file_storage_path: 'c1/vechi.pdf' }, error: null }
  await stergeRegulamentFisier('c1')
  expect(jurnal.indexOf('db.camps.update')).toBeLessThan(jurnal.indexOf('storage.remove 1'))
})

test.each([
  ['image/jpeg', 'regulament.jpg'],
  ['', 'regulament.jpg'],
  ['image/png', 'regulament.png'],
])('un text redenumit ca poză (tip „%s”, %s) e refuzat înainte de urcare', async (type, nume) => {
  raspunsuri.camps = { data: { rules_file_storage_path: null }, error: null }
  const text = new File(['nu sunt o poza, doar notite'], nume, { type })
  await expect(incarcaRegulamentFisier('c1', text)).rejects.toThrow(MESAJ_NU_E_POZA)
  expect(jurnal.some((r) => r.startsWith('storage.upload'))).toBe(false)
})

test('o poză reală ca regulament se urcă în continuare', async () => {
  raspunsuri.camps = { data: { rules_file_storage_path: null }, error: null }
  await incarcaRegulamentFisier('c1', imageFile('regulament.jpg'))
  expect(jurnal).toContain('storage.upload uuid-nou.jpg')
})

test('PDF, Word și Excel nu trec prin verificarea pozelor', async () => {
  raspunsuri.camps = { data: { rules_file_storage_path: null }, error: null }
  const word = new File(['x'], 'regulament.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
  await incarcaRegulamentFisier('c1', pdf())
  await incarcaRegulamentFisier('c1', word)
  expect(jurnal).toContain('storage.upload uuid-nou.pdf')
  expect(jurnal).toContain('storage.upload uuid-nou.docx')
})
