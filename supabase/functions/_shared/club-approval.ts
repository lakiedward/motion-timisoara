import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { enrollmentJson } from "./enrollment-pricing.ts";
import type { EnrollmentOfferKind } from "./subscription-access.ts";

export const CLUB_NOT_APPROVED = "CLUB_NOT_APPROVED";
export const CLUB_NOT_APPROVED_MESSAGE = "Clubul organizator nu este aprobat momentan. Înscrierile sunt oprite.";

export async function offerClubApproved(
  db: Pick<SupabaseClient, "rpc">,
  kind: EnrollmentOfferKind,
  entityId: string,
): Promise<boolean> {
  const { data, error } = await db.rpc("enrollment_offer_club_approved", {
    p_kind: kind,
    p_entity_id: entityId,
  });
  if (error || typeof data !== "boolean") throw new Error("Club approval check failed");
  return data;
}

export function clubNotApprovedBody() {
  return { error: CLUB_NOT_APPROVED_MESSAGE, code: CLUB_NOT_APPROVED };
}

export async function requireOfferClubApproved(
  db: Pick<SupabaseClient, "rpc">,
  kind: string,
  entityId: string,
): Promise<void> {
  let approved: boolean;
  try {
    approved = await offerClubApproved(db, kind as EnrollmentOfferKind, entityId);
  } catch {
    throw enrollmentJson({ error: "Nu am putut verifica oferta. Reîncearcă." }, 503);
  }
  if (!approved) throw enrollmentJson(clubNotApprovedBody(), 409);
}
