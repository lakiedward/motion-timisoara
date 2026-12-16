export type OfferClub = { approved_at: string | null } | null

export function clubClosed(offer: { club_id: string | null; club: OfferClub }) {
  return Boolean(offer.club_id && offer.club && !offer.club.approved_at)
}
