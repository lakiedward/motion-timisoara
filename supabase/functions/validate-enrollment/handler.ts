import { enrollmentAgeReason, type EnrollmentAgeRange } from "../_shared/enrollment-age.ts";
import { getEnrollmentAdultPrice, getEnrollmentChildPrices, validChildIds, type EnrollmentServices, type EnrollmentOffer, type ExistingEnrollment } from "../_shared/enrollment-pricing.ts";
import { campTerms } from "../_shared/camp-deposit.ts";
import type { PriceSnapshot } from "../_shared/price-snapshot.ts";
import { type CourseChoice, resolveCourseChoice, sessionsChoice } from "../_shared/course-package.ts";
import { offerAcceptsEnrollments, SUBSCRIPTION_INACTIVE_MESSAGE } from "../_shared/subscription-access.ts";
import { requireOfferClubApproved } from "../_shared/club-approval.ts";
import { validateRenewal } from "./renewal.ts";
import { cardRecipientRefusal } from "../_shared/payment-recipient.ts";

interface ValidateRequest {
  kind: "COURSE" | "CAMP" | "ACTIVITY";
  entityId: string;
  childIds: string[];
  includeSelf?: boolean;
  sessionPackageSize?: number;
  coursePackageId?: string;
  packageMonth?: string;
}

type Severity = "error" | "warning";

interface ChildResult {
  childId: string;
  name: string;
  eligible: boolean;
  severity?: Severity;
  reason?: string;
  amount?: number;
  currency?: string;
  priceVersion?: string;
  depositAmount?: number;
  pricingSnapshot?: PriceSnapshot;
}

interface AdultResult {
  adultProfileId: string;
  name: string;
  eligible: boolean;
  severity?: Severity;
  reason?: string;
  amount?: number;
  currency?: string;
  priceVersion?: string;
  depositAmount?: number;
  pricingSnapshot?: PriceSnapshot;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function createValidationHandler({ db: supabaseAdmin, getUser, getUserRole }: EnrollmentServices) {
  return async (req: Request) => {
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const user = await getUser(req);
    const role = await getUserRole(user.id);
    if (role !== "PARENT") {
      return json({ error: "Only parents can enroll children" }, 403);
    }

    const body = await req.json();
    if (body?.renewEnrollmentId !== undefined) return await validateRenewal(supabaseAdmin, user.id, body);
    const { kind, entityId, childIds = [], includeSelf }: ValidateRequest = body;
    if (!["CAMP", "COURSE", "ACTIVITY"].includes(String(kind)) || typeof entityId !== "string" || !entityId ||
      !validChildIds(childIds)) {
      return json({ error: "kind, entityId and childIds are required" }, 400);
    }
    if (kind !== "CAMP" && (childIds.length === 0 || includeSelf === true)) {
      return json({ error: "kind, entityId and childIds are required" }, 400);
    }
    if (kind !== "COURSE" && (body.coursePackageId !== undefined || body.packageMonth !== undefined ||
      (body.sessionPackageSize !== undefined && body.sessionPackageSize !== 1))) {
      return json({ error: "Numărul de ședințe nu este valid." }, 400);
    }
    let choice: CourseChoice = sessionsChoice(1);

    let children: { id: string; name: string; birth_date: string | null; parent_id: string }[] = [];
    if (childIds.length) {
      const { data, error: childErr } = await supabaseAdmin
        .from("children")
        .select("id, name, birth_date, parent_id")
        .in("id", childIds);
      if (childErr) return json({ error: "Failed to load children" }, 500);
      children = data ?? [];
    }
    let ageRange: EnrollmentAgeRange | null = null;
    let capacity: number | null = null;
    let offer: EnrollmentOffer;
    let allowCash = kind !== "CAMP";

    if (kind === "COURSE") {
      const { data: course } = await supabaseAdmin
        .from("courses")
        .select("age_from, age_to, capacity, active, price_per_session, currency, eur_ron_rate_micros")
        .eq("id", entityId)
        .single();
      if (!course) return json({ error: "Course not found" }, 404);
      if (!course.active) return json({ error: "Course is not active" }, 400);
      ageRange = course;
      capacity = course.capacity;
      offer = course;
      choice = await resolveCourseChoice(supabaseAdmin, entityId, body);
    } else if (kind === "CAMP") {
      const { data: camp } = await supabaseAdmin
        .from("camps")
        .select("capacity, allow_cash, deposit_mode, deposit_value, deposit_terms_version, currency, eur_ron_rate_micros")
        .eq("id", entityId)
        .single();
      if (!camp) return json({ error: "Camp not found" }, 404);
      capacity = camp.capacity;
      allowCash = camp.allow_cash;
      offer = camp;
    } else {
      const { data: activity } = await supabaseAdmin
        .from("activities")
        .select("capacity, active, age_from, age_to, price, currency, eur_ron_rate_micros")
        .eq("id", entityId)
        .single();
      if (!activity) return json({ error: "Activity not found" }, 404);
      if (!activity.active) return json({ error: "Activity is not active" }, 400);
      ageRange = activity;
      capacity = activity.capacity;
      offer = activity;
    }
    try {
      await requireOfferClubApproved(supabaseAdmin, kind, entityId);
    } catch (response) {
      if (response instanceof Response) return response;
      throw response;
    }
    let acceptsNew: boolean;
    try {
      acceptsNew = await offerAcceptsEnrollments(supabaseAdmin, kind, entityId);
    } catch {
      return json({ error: "Nu am putut verifica oferta. Reîncearcă." }, 503);
    }
    const existing: ExistingEnrollment[] = [];
    if (childIds.length) {
      const { data, error: existingError } = await supabaseAdmin
        .from("enrollments")
        .select("id, child_id, adult_profile_id, status")
        .eq("kind", kind)
        .eq("entity_id", entityId)
        .in("child_id", childIds)
        .in("status", ["PENDING", "ACTIVE"]);
      if (existingError) return json({ error: "Nu am putut verifica înscrierile existente." }, 500);
      existing.push(...(data ?? []));
    }
    if (kind === "CAMP") {
      const { data, error: adultExistingError } = await supabaseAdmin
        .from("enrollments")
        .select("id, child_id, adult_profile_id, status")
        .eq("kind", "CAMP")
        .eq("entity_id", entityId)
        .eq("adult_profile_id", user.id)
        .in("status", ["PENDING", "ACTIVE"]);
      if (adultExistingError) return json({ error: "Nu am putut verifica înscrierile existente." }, 500);
      existing.push(...(data ?? []));
    }
    const ownedIds = children.filter((child) => child.parent_id === user.id).map((child) => child.id);
    const childPrices = ownedIds.length
      ? await getEnrollmentChildPrices(supabaseAdmin, kind, entityId, ownedIds, offer,
        existing.filter((row) => row.child_id), choice)
      : [];
    const byChild = new Map<string, string[]>();
    for (const e of existing) {
      if (!e.child_id) continue;
      byChild.set(e.child_id, [...(byChild.get(e.child_id) ?? []), e.status]);
    }

    const results: ChildResult[] = childIds.map((childId) => {
      const child = children.find((c) => c.id === childId);
      if (!child) {
        return { childId, name: "—", eligible: false, severity: "error", reason: "Copilul nu a fost găsit" };
      }
      if (child.parent_id !== user.id) {
        return { childId, name: "—", eligible: false, severity: "error", reason: "Copilul nu îți aparține" };
      }

      const ageReason = ageRange && enrollmentAgeReason(ageRange, child);
      if (ageReason) return { childId, name: child.name, eligible: false, severity: "error", reason: ageReason };

      const quote = childPrices.find((price) => price.childId === childId);
      if (quote?.reason) return { childId, name: child.name, eligible: false, severity: "error", reason: quote.reason };
      const priceFields = quote ? { amount: quote.amount, currency: quote.currency, ...campTerms(quote, offer),
        pricingSnapshot: quote.snapshot } : {};

      const statuses = byChild.get(childId) ?? [];
      if (statuses.includes("ACTIVE")) {
        return {
          childId,
          name: child.name,
          eligible: false,
          severity: "error",
          reason: "Deja înscris",
        };
      }
      if (!acceptsNew && !statuses.includes("PENDING")) {
        return { childId, name: child.name, eligible: false, severity: "error", reason: SUBSCRIPTION_INACTIVE_MESSAGE };
      }
      if (statuses.includes("PENDING")) {
        return {
          childId,
          name: child.name,
          eligible: true,
          severity: "warning",
          reason: "Există o înscriere neplătită; plata cash nu este disponibilă",
          ...priceFields,
        };
      }

      return { childId, name: child.name, eligible: true, ...priceFields };
    });
    let existingCard = childPrices.some((price) => !price.reason && price.payment?.method === "CARD");
    let adult: AdultResult | null = null;
    if (kind === "CAMP") {
      const { data: profile } = await supabaseAdmin.from("profiles").select("id, name").eq("id", user.id).maybeSingle();
      const quote = await getEnrollmentAdultPrice(
        supabaseAdmin,
        entityId,
        user.id,
        existing.filter((row) => row.adult_profile_id === user.id),
      );
      const name = profile?.name?.trim() || "Tu";
      if (quote.reason === "Tabăra nu are un tarif adult.") {
        adult = null;
      } else if (quote.reason) {
        adult = { adultProfileId: user.id, name, eligible: false, severity: "error", reason: quote.reason };
      } else if (!acceptsNew && !existing.some((row) => row.adult_profile_id === user.id && row.status === "PENDING")) {
        adult = { adultProfileId: user.id, name, eligible: false, severity: "error", reason: SUBSCRIPTION_INACTIVE_MESSAGE };
      } else {
        existingCard ||= quote.payment?.method === "CARD";
        const adultExisting = existing.filter((row) => row.adult_profile_id === user.id);
        const pending = adultExisting.some((row) => row.status === "PENDING");
        adult = {
          adultProfileId: user.id,
          name,
          eligible: true,
          severity: pending ? "warning" : undefined,
          reason: pending ? "Există o înscriere neplătită; plata cash nu este disponibilă" : undefined,
          amount: quote.amount,
          currency: quote.currency,
          ...campTerms(quote, offer),
          pricingSnapshot: quote.snapshot,
        };
      }
    }
    let available: number | null = null;
    if (capacity !== null) {
      const { count, error: capacityError } = await supabaseAdmin
        .from("enrollments")
        .select("id", { count: "exact", head: true })
        .eq("kind", kind)
        .eq("entity_id", entityId)
        .in("status", ["PENDING", "ACTIVE"]);
      if (capacityError) return json({ error: "Nu am putut verifica locurile disponibile." }, 500);
      available = capacity - (count ?? 0);
    }

    const requested = results.filter((r) => r.eligible).length;
    const cardAvailable = (!offer.deposit_mode || offer.deposit_mode === "OFF" || existingCard) &&
      !(await cardRecipientRefusal(supabaseAdmin, kind, entityId));

    return json({
      results,
      adult,
      capacity: { available, requested, sufficient: available === null || available >= requested },
      allowCash,
      cardAvailable,
    });
  };
}
