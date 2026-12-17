import type { EnrollmentChildPrice, EnrollmentOffer } from "./enrollment-pricing.ts";
import { convertToRon } from "./price-snapshot.ts";

export function campTerms(quote: EnrollmentChildPrice, offer: EnrollmentOffer) {
  const snapshot = quote.snapshot;
  const mode = offer.deposit_mode ?? "OFF";
  const value = offer.deposit_value ?? 0;
  if (quote.payment || mode === "OFF" || !snapshot?.amount || snapshot.kind !== "CAMP") {
    return { priceVersion: quote.priceVersion, depositAmount: quote.payment?.deposit_amount ?? 0 };
  }
  const part = mode === "FIXED" ? value : Number((BigInt(snapshot.sourceUnitAmount!) * BigInt(value) + 50n) / 100n);
  return {
    depositTermsVersion: offer.deposit_terms_version ?? null,
    priceVersion: [quote.priceVersion, mode, value, ...(offer.deposit_terms_version ? [offer.deposit_terms_version] : [])].join(":"),
    depositAmount: convertToRon(part, snapshot.sourceCurrency, snapshot.eurRonRateMicros),
  };
}
