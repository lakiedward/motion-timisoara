# Admin: reject a club or withdraw its approval, with a reason

Issue #509. Decisions confirmed by Mihai on 2026-12-15.

## Problem

An admin can only approve a pending club (`approve_club`, 00101). A club that should not be listed stays in
"De aprobat" forever, and an approved club cannot be taken off the site without editing the database. The owner
never learns why.

## Decisions

1. **Reject (pending club).** `reject_club(club_id, reason)` stores `rejected_at`, `rejected_by`,
   `rejection_reason` and `rejection_kind = 'REJECTED'`. The club stays hidden (it has no `approved_at`). A later
   `approve_club` clears all four columns.
2. **Withdraw (approved club).** `unapprove_club(club_id, reason)` clears `approved_at` / `approved_by` and stores
   the same four columns with `rejection_kind = 'WITHDRAWN'`. The club leaves the public lists (`clubs_select`
   requires `approved_at`) and cannot publish new offers (`guard_pending_club_content`). Offers it already
   published stay visible for now, because `offer_listed` checks the subscription, not approval. The dialog
   says so. A separate PR (Bianca, migration 00177) makes listing, enrollment and checkout require an approved
   club; the warning is removed after it lands.
3. **Reason.** Required, 10–500 characters after collapsing whitespace (`private.club_rejection_reason`,
   HINT `club_rejection_reason`). The owner reads it through `my_club()` (it returns `SELECT *`); the owner
   banner is Ilinca's separate PR. No email in v1.
4. **Audit.** Both RPCs write an explicit row (`club.reject`, `club.unapprove`, details `{kind}`) and set
   `motion.audit_explicit` so the generic `clubs` trigger does not add a duplicate.
5. **Privacy.** SELECT on the four new columns is revoked from anon and authenticated; only `my_club()` and
   `admin_clubs()` (SECURITY DEFINER) return them.

## Schema (00176)

- Columns on `clubs`: `rejected_at timestamptz`, `rejected_by uuid` (FK `profiles`, `ON DELETE SET NULL`),
  `rejection_reason text`, `rejection_kind text`.
- Checks: kind in (`REJECTED`, `WITHDRAWN`); reason length 10–500; `rejected_at`, `rejection_reason` and
  `rejection_kind` set together; `rejected_at IS NULL OR approved_at IS NULL`.
- `guard_club_approval` also refuses changes to the rejection columns from non-admins.
- `reject_club`: active ADMIN only (42501), unknown club P0002, approved club P0001 / `club_already_approved`.
  Rejecting again keeps the existing kind, so a withdrawn club keeps its label when the admin edits the reason.
- `unapprove_club`: active ADMIN only, club not approved P0001 / `club_not_approved`.
- `admin_clubs()` adds `rejected_at`, `rejection_kind`, `rejection_reason`, `rejected_by_name`.

## UI (`/admin/clubs`)

- "De aprobat" lists pending clubs without a rejection. Each row has "Aprobă" and "Respinge".
- A new card "Respinse sau cu aprobarea retrasă" lists rejected and withdrawn clubs with a badge
  ("Respins" / "Aprobare retrasă"), the reason, the date and the admin's name, and an "Aprobă" button.
- Approved club rows get "Retrage" next to "Editează".
- `ClubDecisionDialog` asks for the reason (counter, confirm disabled until valid), then calls `rejectClub` or
  `withdrawClubApproval` and reloads the list.
- Audit labels: `club.reject` "Club respins", `club.unapprove` "Aprobare retrasă".

## Tests

- SQL: `supabase/tests/admin-club-rejection` (roles, errors, guard, column grants, `my_club`, `admin_clubs`,
  audit rows, re-approval clears the rejection, trial not duplicated).
- Vitest: API errors, the page flows (reject, rejected card, withdraw), audit labels.

## Out of scope

Owner banner (Ilinca), `offer_listed` approval check (Bianca), owner email.
