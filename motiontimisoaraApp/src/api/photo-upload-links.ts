import { supabase } from '@/lib/supabase'
import { esteImagine, micsoreazaPoza } from '@/lib/media'

export const PHOTO_PLACES = [
  'course_hero',
  'course_gallery',
  'activity_hero',
  'activity_gallery',
  'camp_hero',
  'camp_gallery',
  'club_logo',
  'club_hero',
  'profile_photo',
] as const

export type PhotoPlace = (typeof PHOTO_PLACES)[number]

export type PhotoUploadLinkStatus = 'ready' | 'expired' | 'used' | 'not_found' | 'target_missing'

export type PhotoUploadLink = {
  status: PhotoUploadLinkStatus
  id: string
  place: PhotoPlace | null
  targetId: string | null
  targetName: string | null
  expiresAt: string | null
  usedAt: string | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const TARGET: Record<PhotoPlace, { table: 'courses' | 'activities' | 'camps' | 'clubs'; name: string } | null> = {
  course_hero: { table: 'courses', name: 'name' },
  course_gallery: { table: 'courses', name: 'name' },
  activity_hero: { table: 'activities', name: 'name' },
  activity_gallery: { table: 'activities', name: 'name' },
  camp_hero: { table: 'camps', name: 'title' },
  camp_gallery: { table: 'camps', name: 'title' },
  club_logo: { table: 'clubs', name: 'name' },
  club_hero: { table: 'clubs', name: 'name' },
  profile_photo: null,
}

function empty(id: string, status: PhotoUploadLinkStatus): PhotoUploadLink {
  return { status, id, place: null, targetId: null, targetName: null, expiresAt: null, usedAt: null }
}

async function targetName(place: PhotoPlace, targetId: string): Promise<string | null | undefined> {
  const target = TARGET[place]
  if (!target) return null
  const { data, error } = await supabase
    .from(target.table as 'courses')
    .select(target.name as 'name')
    .eq('id', targetId)
    .maybeSingle()
  if (error) throw error
  if (!data) return undefined
  return ((data as Record<string, string | null>)[target.name] ?? null) || null
}

export async function getPhotoUploadLink(linkId: string, now: Date = new Date()): Promise<PhotoUploadLink> {
  if (!UUID_RE.test(linkId)) return empty(linkId, 'not_found')
  const { data, error } = await supabase
    .from('photo_upload_links')
    .select('id, place, target_id, expires_at, used_at')
    .eq('id', linkId)
    .maybeSingle()
  if (error) throw error
  if (!data) return empty(linkId, 'not_found')
  const place = data.place as PhotoPlace
  const base = {
    id: data.id,
    place,
    targetId: data.target_id,
    expiresAt: data.expires_at,
    usedAt: data.used_at,
  }
  if (data.used_at) return { ...base, status: 'used', targetName: null }
  if (new Date(data.expires_at).getTime() <= now.getTime()) return { ...base, status: 'expired', targetName: null }
  const name = await targetName(place, data.target_id)
  if (name === undefined) return { ...base, status: 'target_missing', targetName: null }
  return { ...base, status: 'ready', targetName: name }
}

const BUCKET: Record<PhotoPlace, string> = {
  course_hero: 'course-photos',
  course_gallery: 'course-photos',
  activity_hero: 'activity-photos',
  activity_gallery: 'activity-photos',
  camp_hero: 'camp-photos',
  camp_gallery: 'camp-photos',
  club_logo: 'club-assets',
  club_hero: 'club-assets',
  profile_photo: 'coach-photos',
}

function folder(place: PhotoPlace, targetId: string): string {
  if (place.endsWith('_gallery')) return `${targetId}/gallery`
  if (place === 'club_logo') return `${targetId}/logo`
  if (place === 'profile_photo') return targetId
  return `${targetId}/hero`
}

export type SavePhotoErrorCode =
  | 'not_image'
  | 'too_large'
  | 'bad_type'
  | 'link_not_found'
  | 'link_used'
  | 'link_expired'
  | 'gallery_full'
  | 'consent_required'
  | 'target_missing'
  | 'failed'

const KNOWN_HINTS: readonly SavePhotoErrorCode[] = [
  'link_not_found',
  'link_used',
  'link_expired',
  'gallery_full',
  'consent_required',
  'target_missing',
]

export class SavePhotoError extends Error {
  readonly code: SavePhotoErrorCode

  constructor(message: string, code: SavePhotoErrorCode) {
    super(message)
    this.code = code
  }
}

/** Storage refusals keep their reason: 413 (too large) and 415 (type not accepted). */
function uploadFailure(error: unknown): SavePhotoError {
  const e = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>
  const text = [e.message, e.statusCode, e.status, e.error]
    .filter((v) => v !== undefined && v !== null)
    .map(String)
    .join(' ')
    .toLowerCase()
  if (text.includes('413') || text.includes('maximum allowed size') || text.includes('too large')) {
    return new SavePhotoError('Poza e prea mare și nu am putut-o micșora. Alege altă poză.', 'too_large')
  }
  if (text.includes('415') || text.includes('mime type') || text.includes('not supported')) {
    return new SavePhotoError('Formatul pozei nu e acceptat. Alege o poză JPG, PNG sau WebP.', 'bad_type')
  }
  return new SavePhotoError('Poza nu a putut fi urcată. Încearcă din nou.', 'failed')
}

export type SavedPhoto = {
  path: string
  photoId: string | null
  linkUsed: boolean
  /** Set when the replaced file could not be removed and is still reachable at its address. */
  warning?: string
}

export const OLD_FILE_LEFT =
  'Poza nouă e salvată, dar cea veche nu s-a putut șterge din stocare și a rămas accesibilă la adresa ei.'

/**
 * Uploads one photo for an upload link and saves it in the same database
 * transaction that checks the link (own, unused, not expired).
 *
 * - hero, club logo/cover and profile photo: the link is consumed together
 *   with the save, so `linkUsed` is true and no separate "mark used" call is
 *   needed;
 * - gallery: each photo is saved while the link stays open; pass
 *   `finish: true` with the last one, or call `markPhotoUploadLinkUsed` on
 *   "Gata". `consent` must be true (the parents' consent checkbox).
 *
 * The replaced file (old hero, logo, profile photo) is removed afterwards;
 * when Storage does not confirm that, the result carries `warning`.
 * Errors are `SavePhotoError` with a Romanian message and a stable code.
 */
async function removeConfirmed(bucket: string, path: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await supabase.storage.from(bucket).remove([path])
      if (!error && (data ?? []).length > 0) return true
    } catch {
      // retried once
    }
  }
  return false
}

export async function savePhotoToUploadLink(
  link: { id: string; place: PhotoPlace; targetId: string },
  file: File,
  options: { consent?: boolean; finish?: boolean } = {},
): Promise<SavedPhoto> {
  if (!esteImagine(file)) throw new SavePhotoError('Poza trebuie să fie o imagine.', 'not_image')
  const bucket = BUCKET[link.place]
  const path = `${folder(link.place, link.targetId)}/${crypto.randomUUID()}.jpg`
  const small = await micsoreazaPoza(file)
  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(path, small, { contentType: 'image/jpeg', upsert: false })
  if (uploadError) throw uploadFailure(uploadError)

  const isGallery = link.place.endsWith('_gallery')
  const { data, error } = await supabase.rpc('save_photo_upload', {
    p_link_id: link.id,
    p_storage_path: path,
    p_consent: options.consent ?? false,
    p_finish: isGallery ? (options.finish ?? false) : true,
  })
  if (error) {
    // A database answer means the transaction rolled back, so the file is
    // unused. Without one (network cut) the save may have gone through: the
    // file stays rather than leave a reference to a missing photo.
    if (error.code) await supabase.storage.from(bucket).remove([path])
    const hint = KNOWN_HINTS.find((h) => h === error.hint)
    throw new SavePhotoError(
      hint ? error.message : 'Poza nu a putut fi salvată. Încearcă din nou.',
      hint ?? 'failed',
    )
  }
  const result = (data ?? {}) as { photoId?: string | null; oldPath?: string | null; used?: boolean }
  const saved: SavedPhoto = { path, photoId: result.photoId ?? null, linkUsed: result.used === true }
  if (result.oldPath && !(await removeConfirmed(bucket, result.oldPath))) saved.warning = OLD_FILE_LEFT
  return saved
}

export async function markPhotoUploadLinkUsed(linkId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('photo_upload_links')
    .update({ used_at: new Date().toISOString() })
    .eq('id', linkId)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}

export async function createPhotoUploadLink(
  place: PhotoPlace,
  targetId: string,
): Promise<{ id: string; expiresAt: string }> {
  const { data, error } = await supabase
    .from('photo_upload_links')
    .insert({ place, target_id: targetId })
    .select('id, expires_at')
    .single()
  if (error) throw error
  return { id: data.id, expiresAt: data.expires_at }
}
