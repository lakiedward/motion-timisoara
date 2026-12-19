import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createCoursePackageSnapshot, createPriceSnapshot, type PriceSnapshot, readPriceSnapshot } from "./price-snapshot.ts";
import { type CourseChoice, monthLabel, snapshotMatchesChoice, snapshotMonthEnded } from "./course-package.ts";

export interface EnrollmentServices {
  db: SupabaseClient;
  getUser: (req: Request) => Promise<{ id: string }>;
  getUserRole: (id: string) => Promise<string | null>;
}

export interface ExistingEnrollment {
  id: string;
  child_id: string | null;
  adult_profile_id?: string | null;
  status: string;
}

export interface EnrollmentPayment {
  method?: string;
  deposit_amount?: number;
  id: string;
  enrollment_id: string;
  amount: number;
  currency: string;
  status: string;
  gateway_txn_id: string | null;
  pricing_snapshot?: PriceSnapshot | null;
}

export interface EnrollmentChildPrice {
  childId?: string;
  adultProfileId?: string;
  amount?: number;
  currency?: string;
  priceVersion?: string;
  reason?: string;
  payment?: EnrollmentPayment;
  snapshot?: PriceSnapshot;
}

export interface EnrollmentOffer {
  deposit_terms_version?: string | null;
  deposit_mode?: string;
  deposit_value?: number;
  currency: string;
  eur_ron_rate_micros?: number | null;
  price?: number;
  price_per_session?: number;
}

export function enrollmentJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function validChildIds(childIds: unknown): childIds is string[] {
  return (
    Array.isArray(childIds) &&
    childIds.every((id) => typeof id === "string" && id.length > 0) &&
    new Set(childIds).size === childIds.length
  );
}

export function validSelection(
  kind: unknown,
  entityId: unknown,
  childIds: unknown,
  includeSelf = false,
): childIds is string[] {
  if (
    !["CAMP", "COURSE", "ACTIVITY"].includes(String(kind)) ||
    typeof entityId !== "string" ||
    entityId.length === 0 ||
    !validChildIds(childIds)
  ) {
    return false;
  }
  if (kind === "CAMP") return childIds.length > 0 || includeSelf;
  return childIds.length > 0 && !includeSelf;
}

export function quoteSubjectKey(
  quote: Pick<EnrollmentChildPrice, "childId" | "adultProfileId">,
) {
  return quote.childId ?? quote.adultProfileId ?? "";
}

async function priceVersion(
  campId: string,
  childId: string,
  amount: number,
  currency: string,
) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([campId, childId, amount, currency]),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function getEnrollmentChildPrices(
  db: SupabaseClient,
  kind: Exclude<PriceSnapshot["kind"], "COMPETITION">,
  entityId: string,
  childIds: string[],
  offer: EnrollmentOffer,
  existing: ExistingEnrollment[],
  choice: CourseChoice,
): Promise<EnrollmentChildPrice[]> {
  const { quantity, coursePackage, month } = choice;
  const pendingIds = existing
    .filter((row) => row.status === "PENDING")
    .map((row) => row.id);
  let payments: EnrollmentPayment[] = [];
  if (pendingIds.length) {
    const result = await db
      .from("payments")
      .select(
        "id, enrollment_id, amount, currency, method, deposit_amount, status, gateway_txn_id, pricing_snapshot",
      )
      .in("enrollment_id", pendingIds);
    if (result.error) {
      throw enrollmentJson(
        { error: "Nu am putut verifica plățile existente." },
        500,
      );
    }
    payments = result.data ?? [];
  }

  return await Promise.all(
    childIds.map(async (childId) => {
      const enrollments = existing.filter((row) => row.child_id === childId);
      if (enrollments.some((row) => row.status === "ACTIVE")) {
        return { childId, reason: "Deja înscris" };
      }
      const childPayments = payments.filter((row) =>
        enrollments.some((enrollment) => enrollment.id === row.enrollment_id)
      );
      if (childPayments.length > 1 || enrollments.length > 1) {
        return {
          childId,
          reason: "Înscrierea are nevoie de verificare. Contactează clubul.",
        };
      }
      const payment = childPayments[0];
      if (
        payment &&
        !["PENDING", "FAILED", "CANCELLED"].includes(payment.status)
      ) {
        return {
          childId,
          reason: "Plata a fost deja procesată. Verifică în Înscrieri.",
        };
      }

      if (payment?.pricing_snapshot) {
        let snapshot: PriceSnapshot;
        try {
          snapshot = await readPriceSnapshot(payment.pricing_snapshot);
        } catch {
          throw enrollmentJson(
            { error: "Oferta salvată nu este validă. Contactează clubul." },
            500,
          );
        }
        if (
          snapshot.kind !== kind ||
          snapshot.entityId !== entityId ||
          snapshot.childId !== childId ||
          snapshot.amount !== payment.amount ||
          snapshot.currency !== payment.currency
        ) {
          throw enrollmentJson(
            { error: "Oferta salvată nu corespunde înscrierii." },
            500,
          );
        }
        if (!snapshotMatchesChoice(snapshot, choice)) {
          return {
            childId,
            reason: snapshot.validMonth && snapshotMonthEnded(snapshot, new Date())
              ? `Plata pentru pachetul lunar din ${monthLabel(snapshot.validMonth)} nu a fost făcută, iar luna s-a încheiat. Contactează clubul ca să anuleze plata, apoi alege din nou.`
              : snapshot.validMonth
              ? `Ai o plată începută pentru pachetul lunar din ${monthLabel(snapshot.validMonth)}. Finalizeaz-o din Înscrieri.`
              : snapshot.packageId || coursePackage
              ? `Ai o plată începută pentru un pachet de ${snapshot.quantity} ședințe. Finalizeaz-o din Înscrieri.`
              : `Pachetul salvat are ${snapshot.quantity} ședințe. Alege acest număr pentru a relua plata confirmată inițial.`,
          };
        }
        return {
          childId,
          amount: snapshot.amount,
          currency: snapshot.currency,
          priceVersion: snapshot.priceVersion,
          payment,
          snapshot,
        };
      }
      if (payment?.gateway_txn_id) {
        if (
          !Number.isSafeInteger(payment.amount) ||
          payment.amount < 0 ||
          payment.currency !== "RON"
        ) {
          throw enrollmentJson(
            {
              error: "Plata existentă nu este în lei sau suma nu este validă. Contactează clubul.",
            },
            409,
          );
        }
        return {
          childId,
          amount: payment.amount,
          currency: "RON",
          payment,
          priceVersion: await priceVersion(
            `${kind}:${entityId}:${payment.id}`,
            childId,
            payment.amount,
            payment.currency,
          ),
        };
      }
      let sourceAmount = kind === "COURSE" ? offer.price_per_session : offer.price;
      let sourceCurrency = offer.currency;
      let sourceRate = offer.eur_ron_rate_micros ?? null;
      if (kind === "CAMP") {
        const result = await db.rpc("enrollment_camp_offer", {
          p_camp_id: entityId,
          p_child_id: childId,
        });
        if (result.error) {
          throw enrollmentJson(
            { error: "Nu am putut calcula prețul taberei. Încearcă din nou." },
            500,
          );
        }
        if (result.data === null || result.data.amount === null) {
          return {
            childId,
            reason: "Nu există o categorie de preț pentru vârsta copilului la începutul taberei.",
          };
        }
        sourceAmount = result.data.amount;
        sourceCurrency = result.data.currency;
        sourceRate = result.data.eur_ron_rate_micros;
      }
      try {
        const snapshot = coursePackage
          ? await createCoursePackageSnapshot(entityId, childId, coursePackage, sourceCurrency, sourceRate, month)
          : await createPriceSnapshot(
            kind,
            entityId,
            childId,
            sourceAmount!,
            sourceCurrency,
            sourceRate,
            quantity,
          );
        return {
          childId,
          amount: snapshot.amount,
          currency: snapshot.currency,
          priceVersion: snapshot.priceVersion,
          payment,
          snapshot,
        };
      } catch {
        throw enrollmentJson(
          {
            error: "Prețul sau cursul valutar nu este valid. Contactează clubul.",
          },
          500,
        );
      }
    }),
  );
}

export async function getEnrollmentAdultPrice(
  db: SupabaseClient,
  entityId: string,
  parentId: string,
  existing: ExistingEnrollment[],
): Promise<EnrollmentChildPrice> {
  const enrollments = existing.filter(
    (row) => row.adult_profile_id === parentId,
  );
  if (enrollments.some((row) => row.status === "ACTIVE")) {
    return { adultProfileId: parentId, reason: "Deja înscris" };
  }
  const pendingIds = existing
    .filter((row) => row.status === "PENDING")
    .map((row) => row.id);
  let payments: EnrollmentPayment[] = [];
  if (pendingIds.length) {
    const result = await db
      .from("payments")
      .select(
        "id, enrollment_id, amount, currency, method, deposit_amount, status, gateway_txn_id, pricing_snapshot",
      )
      .in("enrollment_id", pendingIds);
    if (result.error) {
      throw enrollmentJson(
        { error: "Nu am putut verifica plățile existente." },
        500,
      );
    }
    payments = result.data ?? [];
  }
  const adultPayments = payments.filter((row) => enrollments.some((enrollment) => enrollment.id === row.enrollment_id));
  if (adultPayments.length > 1 || enrollments.length > 1) {
    return {
      adultProfileId: parentId,
      reason: "Înscrierea are nevoie de verificare. Contactează clubul.",
    };
  }
  const payment = adultPayments[0];
  if (payment && !["PENDING", "FAILED", "CANCELLED"].includes(payment.status)) {
    return {
      adultProfileId: parentId,
      reason: "Plata a fost deja procesată. Verifică în Înscrieri.",
    };
  }
  if (payment?.pricing_snapshot) {
    let snapshot: PriceSnapshot;
    try {
      snapshot = await readPriceSnapshot(payment.pricing_snapshot);
    } catch {
      throw enrollmentJson(
        { error: "Oferta salvată nu este validă. Contactează clubul." },
        500,
      );
    }
    if (
      snapshot.kind !== "CAMP" ||
      snapshot.entityId !== entityId ||
      snapshot.adultProfileId !== parentId ||
      snapshot.amount !== payment.amount ||
      snapshot.currency !== payment.currency
    ) {
      throw enrollmentJson(
        { error: "Oferta salvată nu corespunde înscrierii." },
        500,
      );
    }
    return {
      adultProfileId: parentId,
      amount: snapshot.amount,
      currency: snapshot.currency,
      priceVersion: snapshot.priceVersion,
      payment,
      snapshot,
    };
  }
  const result = await db.rpc("enrollment_camp_adult_offer", {
    p_camp_id: entityId,
  });
  if (result.error) {
    throw enrollmentJson(
      { error: "Nu am putut calcula prețul adult. Încearcă din nou." },
      500,
    );
  }
  if (result.data === null || result.data.amount === null) {
    return {
      adultProfileId: parentId,
      reason: "Tabăra nu are un tarif adult.",
    };
  }
  try {
    const snapshot = await createPriceSnapshot(
      "CAMP",
      entityId,
      null,
      result.data.amount,
      result.data.currency,
      result.data.eur_ron_rate_micros ?? null,
      1,
      parentId,
    );
    return {
      adultProfileId: parentId,
      amount: snapshot.amount,
      currency: snapshot.currency,
      priceVersion: snapshot.priceVersion,
      payment,
      snapshot,
    };
  } catch {
    throw enrollmentJson(
      { error: "Prețul sau cursul valutar nu este valid. Contactează clubul." },
      500,
    );
  }
}
