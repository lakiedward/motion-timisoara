# Club created from a coach account

Status: accepted by the owner on 2026-12-15 with all recommendations (see
"Owner decisions"). Implementation follows the delivery plan, one PR at a time.
Requested by Titi on 2026-12-15; the owner chose "Club din contul de antrenor"
over a separate club account.

## Goal

A coach (Titi) creates his own club ("Triatlon Team Timișoara") from the panel,
keeps a single login, switches between the coach view and the club view, and
invites other coaches (Marcel Rădădean) with a link they can open on the phone.

## Current state (master 266cd689, migrations up to 00165)

- `profiles.role` holds exactly one of ADMIN, CLUB, COACH, PARENT. The JWT hook
  copies it into `app_role`.
- `clubs.owner_user_id` is `UNIQUE` and points at `profiles.id`; a club account
  is created by `register-club`, which creates a new auth user and sets the role
  to CLUB. A new club waits for admin approval (`approved_at`, migration 00101)
  and cannot publish offers until approved.
- `my_club_ids()` already selects by `owner_user_id` only, without a role check,
  and the club storage policies (00089) are ownership-based already.
- After replaying migrations 00001–00165 (latest definition of each policy and
  function), 19 live database objects test the CLUB role. Three of them already
  accept COACH in the same list (`locations_select`, `is_public_profile`,
  `private.viewer_reads_all_organizers`). The other 16 need the rewrite:
  - policies: `club_announcements` insert/select/update, `camps_insert`,
    `competitions_insert`, `camp_templates` select/insert/update/delete;
  - functions: `save_camp_template`, `record_attendance_transaction`,
    `activity_attendance_roster`, `get_cash_payments`,
    `private.is_camp_location_staff`, `private.location_session_audience`,
    `private.list_coach_live_locations`.
  Several of these functions branch on the role (`IF v_role = 'CLUB'`).
- Edge functions that choose the club by the caller's role: `stripe-connect`,
  `create-managed-coach`, `mark-cash-paid`, `location-reverse`, `moti-guide`
  (club or coach guide catalog) and `mcp`. The parent payment path derives the
  recipient from the offer (`_shared/payment-recipient.ts`) and needs no change.
  39 app source files read `role === 'CLUB'`; `/club/*` routes use `RequireRole`.
- Subscriptions are off since 2026-12-14 (`SUBSCRIPTIONS_OFFERED = false`,
  migration 00163): every coach and club account is free, and
  `private.club_coach_limit()` returns no limit. The subscription Edge functions
  stay in the repo unused; this design does not touch them.
- Coach invitation codes already exist: the club generates a code
  (`club_invitation_codes`, `InviteCodesSection`), and `redeem_coach_invitation`
  either joins an existing coach to the club or turns a PARENT into a COACH and
  joins in the same transaction. There is no link: the code is typed by hand.
- The MCP server (`supabase/functions/mcp`, on master with 00158) resolves one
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
- Scope: the 16 objects listed under "Current state". Club storage policies
  are already ownership-based (00089) and stay as they are.
- `guard_pending_club_content` and admin approval are unchanged.
- Every rewritten policy gets an isolated SQL test for three callers: a CLUB
  owner, a COACH owner, and a COACH member who must not gain club rights.

### Edge functions

- Functions that pick the subject by role get an explicit `as: "coach" | "club"`
  input. The server checks ownership for `club`; it never trusts a club id from
  the request. Default stays the caller's role, so existing clients keep working.
- `stripe-connect`: `as: "club"` onboards and reads `clubs.stripe_account_id`;
  `as: "coach"` keeps `coach_profiles.stripe_account_id`.
- `create-managed-coach`, `mark-cash-paid`, `location-reverse`: accept a COACH
  who owns the club in question.
- `moti-guide`: in the club view the coach owner gets the club guide catalog.
- Camp participation and live location: after 00169,
  `private.is_camp_location_staff` accepts the coach owner of the camp's club.
  That gives him participants/arrive/depart in `camp_participation_transaction`
  like a CLUB owner. The Edge functions in front of it (`coach-live-location` and
  the camp participation path) must not filter on the CLUB role.
- Admin rule (admin pair PR): a club owner may only be a CLUB or COACH profile.
  An admin must not assign a PARENT as owner, because owner rights now follow
  ownership.
- Subscription functions are dormant (2026-12-14) and are not changed. If
  subscriptions return, a coach who owns a club needs its own design then.

### Payments (Stripe Connect)

- Two separate Express accounts, as today: the club's (club CUI and IBAN) and the
  coach's own (PFA or none). They are different legal recipients and must not
  be merged.
- `payment_recipient` on courses stays COACH or CLUB. Offers created in the club
  view default to CLUB. Titi's existing coach offers stay his and keep paying
  him; moving them to the club is a manual, per-offer choice (decision for the
  owner, see below).
- Platform fee rules (2026-11-03) are unchanged.
- `register-club` creates the club's Express account at registration. For a
  club created from a coach account, the account is created only when the
  owner starts "Plăți cu cardul" in the club view. Without subscriptions Motion
  pays Connect's per-account and payout fees, so no idle account is opened.

### Subscriptions

- None. Coach and club accounts are free (2026-12-14, 00163): creating the club
  starts no trial and no plan, and there is no coach limit per club.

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
- `/invitatie/:code` (public web route). The link opens the website; the
  native apps have no https App Links / Universal Links yet (that needs the
  public domain and its association files), so opening it in the app is later.
  1. Shows the club name from a new RPC `preview_club_invitation(code)`, which
     returns only the club name and the state (no ids, counts or dates). No
     separate rate limit: codes carry 40 random bits, so guessing one is
     impractical, and an unknown code reveals nothing. If the preview fails,
     the page still works without the club name.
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
  (default coach). Owned by the MCP maintainer. `mcp/context.ts` and about a
  dozen tool checks read `ctx.role === "CLUB"` today. Club tools must call the
  same ownership-checked paths.

### Admin hooks (admin pair PR by the admin owner)

- **Stored ANAF state.** Today the admin "Verificat la ANAF" badge is inferred
  from a company name being present. Add `clubs.anaf_verified_at timestamptz`
  and `clubs.anaf_checked_name text`. They are written only by the server after
  the ANAF lookup: `register-club` and the new club-creation Edge function
  (PR 3, which carries the migration). A guard trigger keeps both columns out
  of reach of the club owner's UPDATE, like `guard_club_approval`.
- **Rejection and approval withdrawal with a reason.** Add
  `clubs.rejected_at`, `rejected_by` and `rejection_reason`, plus admin RPCs to
  reject a pending club and to withdraw an approval (which clears `approved_at`).
  A rejected or withdrawn club has `approved_at` NULL, so
  `guard_pending_club_content` already stops it from publishing. The same guard
  trigger protects the new columns from the owner. The admin owner builds the
  columns, RPCs, admin screens and audit log (`private.log_admin_action`) in the
  pair PR after PR 4. `approve_club` will log through the same helper.
- The DB PR (PR 2) tests that `admin_clubs()` lists and `approve_club()`
  approves a coach-owned club.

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
| 3 | Edge functions: `as` input for Stripe Connect, managed coach, cash, location, Moti; club creation for a logged-in coach; contract tests | 2 | Function deploy after the owner's card |
| 4 | App: "Creează clubul propriu", `Antrenor / Club` switch, guards, club pages for a coach owner (39 files read the CLUB role) | 2, 3 | Clip after approval |
| 5 | MCP: club context for coach owners | 2, 3 | MCP maintainer |

Estimated size: PR 2 is the largest and riskiest (16 database objects, five of
them attendance or live location functions with role branches).

## Risks

- **Privilege leak through a missed role check:** a COACH member could gain
  club rights if a rewritten policy tests "is a coach" instead of "owns this
  club". Mitigation: per-site SQL tests with the three callers above.
- **Wrong payout recipient:** a club offer paid to the coach account or the
  reverse. Mitigation: the club view defaults to CLUB; the payment form shows
  the recipient name; server derives the Connect account from the offer.
- **Attendance and live location:** these functions decide who may record
  attendance or see a coach's position. A wrong branch either blocks the owner
  or shows positions to the wrong club. Mitigation: decide by the occurrence's
  club, and add SQL tests for a coach owner and for Marcel on a club course.
- **Connect costs:** each club with card payments is one more Express account
  whose fees Motion pays without subscription revenue. Mitigation: create it
  only on explicit onboarding.
- **Subscriptions returning:** the coach-owner case is not designed for paid
  plans. Turning `SUBSCRIPTIONS_OFFERED` back on needs a separate decision.
- **Leaving or deleting:** deleting the coach account cascades to the club
  (`ON DELETE CASCADE` on `owner_user_id`). Club transfer to another owner is
  out of scope.

## Owner decisions (2026-12-15, all recommendations accepted)

1. Titi's existing coach offers: stay on the coach and keep paying him, or be
   moved to the club? Recommended: stay; move manually per offer.
2. Invitation link defaults: 1 use, 14 days. Recommended as written.
3. Admin approval stays mandatory for a club created from a coach account.
   Recommended: yes.
4. The club needs its own valid CUI (ANAF check), as in club registration.
   Recommended: yes, because card payments go to the club as a legal entity.

Accepted on 2026-12-15: Titi's existing offers stay on his coach account and
move to the club manually, one by one; invitation links have 1 use and expire
after 14 days; admin approval stays mandatory; the club needs its own CUI
verified with ANAF, like any club.

## Implementation notes (master c7988506, 2026-12-21)

These notes describe the implementation at this revision. The decisions above
are unchanged.

- **CUI and ANAF.** An unknown, deregistered or inactive company stops creation.
  As in the [signup specification](2026-11-02-club-signup-cui.md), an ANAF
  outage allows a pending club with an unverified CUI. The admin sees the
  verification status. Admin approval remains mandatory. The approval
  function checks the admin role and pending state without requiring an ANAF
  timestamp. See create-own-club-contract.test.ts, migrations 00171 and
  00176, and PendingClubsCard.tsx.
- **Existing offers.** In migration 00171, create_own_club inserts the club,
  its sports and the owner's membership. It leaves existing offers and their
  payment recipients untouched. The per-offer decision above does not specify
  who performs a later move or which interface they use.
- **Request context.** In supabase/functions/mark-cash-paid/handler.ts,
  authorization follows the offer and its club owner. In
  supabase/functions/location-reverse/handler.ts, enabled COACH, CLUB and
  ADMIN accounts can request a lookup. Neither operation needs an explicit
  coach/club selector.
