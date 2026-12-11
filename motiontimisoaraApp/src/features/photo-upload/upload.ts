import { MAX_POZE_GALERIE } from '@/api/photo-gallery'
import { SavePhotoError, savePhotoToUploadLink, type PhotoPlace } from '@/api/photo-upload-links'
import { mesajEroarePoza } from '@/lib/image-signature'
import { motivUrcareEsuata } from '@/lib/upload-error'

export type SinglePlace = Exclude<
  PhotoPlace,
  'course_gallery' | 'activity_gallery' | 'camp_gallery'
>

export type UploadTarget = { id: string; place: PhotoPlace; targetId: string }

export type LinkClosed = 'used' | 'expired'

const GALERIE_PLINA = 'Galeria are deja 12 poze. Șterge una ca să adaugi alta.'

export function linkClosedBy(error: unknown): LinkClosed | null {
  if (!(error instanceof SavePhotoError)) return null
  if (error.code === 'link_used') return 'used'
  if (error.code === 'link_expired') return 'expired'
  return null
}

export function uploadErrorText(error: unknown): string {
  return error instanceof SavePhotoError
    ? error.message
    : mesajEroarePoza(error, motivUrcareEsuata(error))
}

export async function addGalleryPhotos(
  link: UploadTarget,
  files: File[],
  existing: number,
  onClosed: (reason: LinkClosed) => void,
): Promise<{ adaugate: number; refuzate: string[] }> {
  let adaugate = 0
  const refuzate: string[] = []
  for (const file of files) {
    if (existing + adaugate >= MAX_POZE_GALERIE) {
      refuzate.push(GALERIE_PLINA)
      break
    }
    try {
      await savePhotoToUploadLink(link, file, { consent: true })
      adaugate += 1
    } catch (error) {
      const closed = linkClosedBy(error)
      if (closed) {
        onClosed(closed)
        break
      }
      if (error instanceof SavePhotoError && error.code === 'gallery_full') {
        refuzate.push(GALERIE_PLINA)
        break
      }
      refuzate.push(`${file.name}: ${uploadErrorText(error)}`)
    }
  }
  return { adaugate, refuzate }
}

export const QUERIES_AFTER_UPLOAD: Record<SinglePlace, readonly (readonly unknown[])[]> = {
  course_hero: [],
  activity_hero: [],
  camp_hero: [['taberele-mele']],
  club_logo: [['my-club']],
  club_hero: [['my-club']],
  profile_photo: [['my-coach-photo']],
}
