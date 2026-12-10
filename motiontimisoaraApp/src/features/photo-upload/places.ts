import type { Role } from '@/api/auth'
import type { PhotoPlace } from '@/api/photo-upload-links'
import {
  galerieActivitate,
  galerieCurs,
  galerieTabara,
  type GalerieTinta,
} from '@/api/photo-gallery'

type Offer = 'courses' | 'activities' | 'camps'

type PlaceInfo = {
  label: string
  offer: Offer | null
  kind: 'gallery' | 'hero' | 'club_logo' | 'club_hero' | 'profile'
}

export const PLACE_INFO: Record<PhotoPlace, PlaceInfo> = {
  course_gallery: { label: 'Galeria cursului', offer: 'courses', kind: 'gallery' },
  activity_gallery: { label: 'Galeria activității', offer: 'activities', kind: 'gallery' },
  camp_gallery: { label: 'Galeria taberei', offer: 'camps', kind: 'gallery' },
  course_hero: { label: 'Poza principală a cursului', offer: 'courses', kind: 'hero' },
  activity_hero: { label: 'Poza principală a activității', offer: 'activities', kind: 'hero' },
  camp_hero: { label: 'Poza principală a taberei', offer: 'camps', kind: 'hero' },
  club_logo: { label: 'Logoul clubului', offer: null, kind: 'club_logo' },
  club_hero: { label: 'Coperta clubului', offer: null, kind: 'club_hero' },
  profile_photo: { label: 'Poza ta de profil', offer: null, kind: 'profile' },
}

export function galleryTarget(place: PhotoPlace, targetId: string): GalerieTinta | null {
  if (place === 'course_gallery') return galerieCurs(targetId)
  if (place === 'activity_gallery') return galerieActivitate(targetId)
  if (place === 'camp_gallery') return galerieTabara(targetId)
  return null
}

function portal(role: Role): '/club' | '/coach' {
  return role === 'CLUB' ? '/club' : '/coach'
}

export function editPath(
  role: Role,
  place: PhotoPlace | null,
  targetId: string | null,
  targetExists = true,
): string {
  if (!place) return role === 'CLUB' ? '/club' : role === 'COACH' ? '/coach' : '/'
  const info = PLACE_INFO[place]
  if (info.kind === 'club_logo' || info.kind === 'club_hero') return '/club/profile'
  if (info.kind === 'profile') return '/coach/profile'
  const base = `${portal(role)}/${info.offer}`
  return targetExists && targetId ? `${base}/${targetId}/edit` : base
}
