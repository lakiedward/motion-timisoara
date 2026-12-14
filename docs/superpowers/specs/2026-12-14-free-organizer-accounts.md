# Free coach and club accounts (2026-12-14)

Owner decision, relayed by the project lead: Motion România drops coach and club subscriptions.

## Scope

1. Coach and club accounts are free. No feature depends on a subscription.
2. Hidden from organizers and visitors: `/coach/abonament`, `/club/abonament`, `/preturi`,
   the „Abonament” menu entries, `CoachSubscriptionBanner`, the Footer „Prețuri” link and
   „Abonamentul se plătește separat” on the card payments month card.
   Not in this PR: the subscription sections of `/termeni`. Removing them changes the terms
   hash, so `TERMS_VERSION` must go to 1.4 in the app and in `_shared/terms-version.ts`, and
   `create-enrollment` refuses (409 `TERMS_CHANGED`) every checkout whose app version differs
   from its own. That needs one coordinated release (Edge deploy together with the web
   publish) and stays a separate owner decision.
3. Kept in the repository, unused by the organizer UI: subscription pages and API modules,
   `create-subscription-checkout`, `billing-portal`, `change-subscription-plan`,
   `subscription-billing`, the subscription webhook and email functions, the tables and
   `/admin/subscriptions` (the admin can still read the existing rows).
4. Parent card payments are unchanged (destination charge, application fee equal to the
   Stripe fee, refunded down by `stripe-webhook`).

## Design

- `SUBSCRIPTIONS_OFFERED = false` in `src/lib/store-compliance.ts` drives
  `subscriptionSalesAllowed()` and the new `subscriptionOnly()`. Every organizer and public
  subscription surface already read `subscriptionSalesAllowed()`; the menu entries, routes
  and terms sections move from `webOnly()` to `subscriptionOnly()`. `webOnly()` now means only
  „not native”, because `/oauth/consent` (MCP) and `/admin/subscriptions` use it.
- The three retired routes redirect (`/preturi` → `/`, `/coach/abonament` → `/coach`,
  `/club/abonament` → `/club`) instead of a 404, because old emails, Stripe return URLs and
  bookmarks point there. Native builds still register none of them.
- SQL: migration `00163_free_organizer_accounts.sql` makes
  `private.subscriber_has_access_at()` true for every well formed subscriber and
  `private.club_coach_limit()` NULL. All visibility policies, the enrollment trigger, the
  renewal and package checkout checks, `enrollment_offer_has_access()` (used by the Edge
  Functions) and the club coach limit read these two functions, so no Edge Function needs a
  redeploy.
- Moti: the shared `plan` guide now says the account is free and that Motion issues no
  invoice for it, opens „Plăți cu cardul” and is available on native too. The invoice
  clarification no longer mentions a Motion subscription.

## Live steps (not part of the PR)

- Apply migration 00163 (Dana, after the owner's card).
- Unschedule cron job `subscription-emails` (`SELECT public.call_send_subscription_emails();`).
  On 2026-12-14 it sends nothing because `launch_at` is NULL and the only row is a trial
  without a plan, but it would start sending if `launch_at` were ever set.
- Moti: no Edge redeploy is needed for the web answer (the catalog ships in the web
  bundle); redeploy `moti-guide` only to sync its copy of the catalog used for AI matching.
- MCP `get_account` still returns the subscription and a `/abonament` link (Matei).

## Verification

- `pwsh -NoProfile -File supabase/tests/run-free-organizer-accounts.ps1`
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run build:native`
- Browser at 390 × 844: coach and club panels have no „Abonament” entry or banner; the
  retired routes redirect.
