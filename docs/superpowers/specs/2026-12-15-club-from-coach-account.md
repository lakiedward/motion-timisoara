# Club created from a coach account

Status: proposal for the owner's review. No code, migration or deployment yet.
Requested by Titi on 2026-12-15; the owner chose "Club din contul de antrenor"
over a separate club account.

## Goal

A coach (Titi) creates his own club ("Triatlon Team Timișoara") from the panel,
keeps a single login, switches between the coach view and the club view, and
invites other coaches (Marcel Rădădean) with a link they can open on the phone.

## Current state (master 266cd689)

- `profiles.role` holds exactly one of ADMIN, CLUB, COACH, PARENT. The JWT hook
  copies it into `app_role`.
- `clubs.owner_user_id` is `UNIQUE` and points at `profiles.id`; a club account
  is created by `register-club`, which creates a new auth user and sets the role
  to CLUB. A new club waits for admin approval (`approved_at`, migration 00101)
  and cannot publish offers until approved.
- `my_club_ids()` already selects by `owner_user_id` only, without a role check.
  About 30 database sites (policies, storage policies, attendance and live
  location functions, camp templates, cash payments) also require
  `role = 'CLUB'`. Several functions branch on the role (`IF v_role = 'CLUB'`).
- Edge functions that choose the subject by role: `stripe-connect`,
  `create-subscription-checkout`, `billing-portal`, `change-subscription-plan`,
  `create-managed-coach`, `mark-cash-paid`, `location-reverse`,
  `send-subscription-emails`. About 34 app files read `role === 'CLUB'`;
  `/club/*` routes use `RequireRole`.
- Coach invitation codes already exist: the club generates a code
  (`club_invitation_codes`, `InviteCodesSection`), and `redeem_coach_invitation`
  either joins an existing coach to the club or turns a PARENT into a COACH and
  joins in the same transaction. There is no link: the code is typed by hand.
- A coach in `club_coaches` of a club with an active subscription is covered by
  that subscription (`my_covering_club_ids`). The club plan limits the number of
  coaches (`enforce_club_coach_limit`).
- The MCP server (`supabase/functions/mcp`, not yet on master) resolves one
  context per login: COACH or CLUB.

## Options considered

| Option | Data change | Risk | Verdict |
|---|---|---|---|
| A. Club owned by the coach login, role stays COACH | Ownership via existing `clubs.owner_user_id`; role checks become ownership checks | Medium: many checks to rewrite, but authorization gets stricter (by entity, not by label) | **Recommended** |
| B. Roles array (`profiles.roles text[]`) | New column, JWT claim and every `get_my_role()` caller | High: every policy and branch must decide which role applies | Rejected |
| C. Hidden second account linked to the coach | Two auth users, session switching | High: two sessions on native, password resets, push bindings | Rejected by the owner |

## Proposed design (option A)

### Data model

- A club has one owner: `clubs.owner_user_id`, unchanged. It may now point at a
  COACH profile as well as a CLUB profile. Still one club per login (the
  `UNIQUE` stays); a second club per coach is out of scope.
- `profiles.role` stays single. Titi remains COACH. Existing CLUB accounts keep
  working unchanged; there is no data migration.
- "Can act as club X" means `clubs.owner_user_id = auth.uid()` and the caller is
  active. New helper `private.caller_owns_club(p_club_id)`; `my_club_ids()` is
  reused for lists.
- On creation the owner's `coach_profiles` row is inserted into `club_coaches`,
  so the owner can be picked as the coach of club courses.
- New RPC `create_own_club(...)` (SECURITY DEFINER, caller identity only):
  requires role COACH, no club owned yet, same fields and CUI/ANAF check as
  `register-club`; inserts the club pending approval, its sports, and the owner
  in `club_coaches`. No new auth user, no role change. The ANAF lookup stays in
  an Edge function (`register-club` gains a "logged-in coach" path, or a small
  `create-own-club` function wraps the RPC).

### RLS and database functions

- Replace `get_my_role() = 'CLUB'` / `p.role = 'CLUB'` with ownership of the
  specific row's club (`club_id IN (SELECT my_club_ids())` or the owner
  comparison already present next to it). Where both role and owner are
  checked today, the role clause is dropped.
- Functions that branch on the role decide by the entity instead: if the course,
  camp, activity or occurrence belongs to a club the caller owns, use the club
  path; otherwise use the coach path. This removes the ambiguity of a login
  that is both.
- Storage policies for club assets (`00004`, lines 81–93) switch to ownership.
- `guard_pending_club_content` and admin approval are unchanged.
- Every rewritten policy gets an isolated SQL test for three callers: a CLUB
  owner, a COACH owner, and a COACH member who must not gain club rights.

### Edge functions

- Functions that pick the subject by role get an explicit `as: "coach" | "club"`
  input. The server checks ownership for `club`; it never trusts a club id from
  the request. Default stays the caller's role, so existing clients keep working.
- `stripe-connect`: `as: "club"` onboards and reads `clubs.stripe_account_id`;
  `as: "coach"` keeps `coach_profiles.stripe_account_id`.
- Subscription checkout, billing portal and plan change: `as: "club"` targets
  the club subscription (`/club/abonament`).
- `create-managed-coach`, `mark-cash-paid`, `location-reverse`: accept a COACH
  who owns the club in question.

### Payments (Stripe Connect)

- Two separate Express accounts, as today: the club's (club CUI and IBAN) and the
  coach's own (PFA or none). They are different legal recipients and must not
  be merged.
- `payment_recipient` on courses stays COACH or CLUB. Offers created in the club
  view default to CLUB. Titi's existing coach offers stay his and keep paying
  him; moving them to the club is a manual, per-offer choice (decision for the
  owner, see below).
- Platform fee rules (2026-11-03) are unchanged.

### Subscriptions

- The club pays the club plan. Because the owner is in `club_coaches`, the club
  subscription already covers his coach activity through
  `my_covering_club_ids`; no second coach subscription is needed while the club
  plan is active.
- Open question: whether the owner counts toward the club's coach limit.
- Native builds: creating the club is allowed in the app, but club plan prices
  and checkout stay web-only (`subscriptionSalesAllowed()`).

### Switching views

- After login a COACH who owns a club sees a compact switch at the top of the
  panel: `Antrenor | Club`. It changes the route prefix (`/coach` ↔ `/club`) and
  is remembered on the device. CLUB accounts see no switch.
- `RequireRole` for `/club/*` accepts CLUB, or COACH with an owned club. The
  auth context exposes `ownedClub` (id, name, approved) from `my_club()`.
- While the club is pending approval, the club view shows the existing
  "așteaptă aprobarea" state; club offers cannot be published (database guard).
- Entry point: in the coach panel "Adaugă" list, a row "Creează clubul propriu",
  shown only while the coach owns no club. It opens the same form as club
  registration without the email/password step.

### Invitation link

- The club's "Antrenori" page gets "Trimite invitație" next to the codes: it
  creates a code (default: 1 use, expires in 14 days) and opens the system share
  sheet with:
  "Ai primit invitație să te înscrii în Motion România ca antrenor la clubul
  {club}. Deschide linkul: https://{domain}/invitatie/{code}"
- `/invitatie/:code` (public route, native deep link included):
  1. Shows the club name from a new RPC `preview_club_invitation(code)`, which
     returns only the club name and validity (no ids, no counts); rate limited.
  2. Logged out: "Creează cont de antrenor" (CoachSignupPage with the code
     prefilled through the existing invitation draft) or "Am deja cont".
  3. Logged in as COACH: one button "Intră în club", which calls the existing
     redemption path. Logged in as PARENT: the existing upgrade to COACH.
     CLUB or ADMIN: a clear "contul acesta nu poate fi antrenor" message.
- The manual code entry in `CoachClubsSection` stays.
- Email sending is not part of this; the owner shares the link himself
  (WhatsApp, SMS, email).

### MCP

- The MCP context today is COACH or CLUB per login. After the database change,
  a COACH who owns a club gets club tools with an explicit `as` argument
  (default coach). Owned by the MCP maintainer, after the MCP server is on
  master. Club tools must call the same ownership-checked paths.

### Existing accounts

- Production currently has the admin and Titi's coach account only (cleanup of
  2026-12-09). No migration of existing data is needed.
- Existing CLUB accounts (future or test) keep the current behavior.
- Admin "Cluburi" list shows the owner type (club account / coach account).

## Delivery plan (5 PRs)

| # | PR | Depends on | Notes |
|---|---|---|---|
| 1 | Invitation link `/invitatie/:code`, share text, preview RPC, signup prefill | none | Works for existing clubs; can ship first |
| 2 | Database: `caller_owns_club`, rewrite of CLUB role checks to ownership, `create_own_club` RPC, isolated SQL tests | none | Migration applied by Dana after the owner's card |
| 3 | Edge functions: `as` input for Stripe Connect, subscriptions, managed coach, cash, location; contract tests | 2 | Function deploy after the owner's card |
| 4 | App: "Creează clubul propriu", `Antrenor / Club` switch, guards, club pages for a coach owner | 2, 3 | Clip after approval |
| 5 | MCP: club context for coach owners | 2, 3, MCP on master | MCP maintainer |

Estimated size: PR 2 is the largest and riskiest (about 30 database sites).

## Risks

- **Privilege leak through a missed role check:** a COACH member could gain
  club rights if a rewritten policy tests "is a coach" instead of "owns this
  club". Mitigation: per-site SQL tests with the three callers above.
- **Wrong payout recipient:** a club offer paid to the coach account or the
  reverse. Mitigation: the club view defaults to CLUB; the payment form shows
  the recipient name; server derives the Connect account from the offer.
- **Native subscription rules:** the switch must not expose club prices or
  checkout in native builds.
- **Leaving or deleting:** deleting the coach account cascades to the club
  (`ON DELETE CASCADE` on `owner_user_id`). Club transfer to another owner is
  out of scope.

## Decisions for the owner

1. Does the owner count toward the club plan's coach limit? Recommended: no.
2. Should the club subscription replace Titi's coach subscription while active?
   Recommended: yes (already covered by existing rules).
3. Titi's existing coach offers: stay on the coach and keep paying him, or be
   moved to the club? Recommended: stay; move manually per offer.
4. Invitation link defaults: 1 use, 14 days. Recommended as written.
5. Admin approval stays mandatory for a club created from a coach account.
   Recommended: yes.
