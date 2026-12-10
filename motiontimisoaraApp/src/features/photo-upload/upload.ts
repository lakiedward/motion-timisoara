import { schimbaPozaHero } from '@/api/camp-photos'
import { setClubImage } from '@/api/club-images'
import { setMyCoachPhoto } from '@/api/coach-profile/coach-photo'
import { schimbaPozaOferta } from '@/api/offer-hero'
import type { PhotoPlace } from '@/api/photo-upload-links'

export type SinglePlace = Exclude<
  PhotoPlace,
  'course_gallery' | 'activity_gallery' | 'camp_gallery'
>

export function uploadSinglePhoto(
  place: SinglePlace,
  targetId: string,
  file: File,
): Promise<string> {
  switch (place) {
    case 'course_hero':
      return schimbaPozaOferta('courses', 'course-photos', targetId, file)
    case 'activity_hero':
      return schimbaPozaOferta('activities', 'activity-photos', targetId, file)
    case 'camp_hero':
      return schimbaPozaHero(targetId, file)
    case 'club_logo':
      return setClubImage(targetId, 'logo', file)
    case 'club_hero':
      return setClubImage(targetId, 'hero', file)
    case 'profile_photo':
      return setMyCoachPhoto(file)
  }
}

export const QUERIES_AFTER_UPLOAD: Record<SinglePlace, readonly (readonly unknown[])[]> = {
  course_hero: [],
  activity_hero: [],
  camp_hero: [['taberele-mele']],
  club_logo: [['my-club']],
  club_hero: [['my-club']],
  profile_photo: [['my-coach-photo']],
}
