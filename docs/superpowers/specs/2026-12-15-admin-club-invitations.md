# Admin view and revocation of club invitation codes

Status: ordered by the project lead on 2026-12-15 (admin audit, item 2, gap of #513).
Migration `00172_admin_club_invitations.sql`. Depends on `00170_admin_audit_log.sql` (PR #516, merged).

## Problem

Since #513 clubs share coach invitation links (`/invitatie/:code`, 1 use, 14 days). RLS
already lets an ADMIN read and edit `club_invitation_codes`, but the panel had no screen:
the admin could not see which codes are open, for which club, or stop a leaked link.

## Design

- `public.admin_club_invitations(p_include_inactive boolean DEFAULT false)`, ADMIN only:
  code, club, creator name, created, uses, expiry, state and revocation time, newest first,
  at most 500 rows. By default only active codes.
- State: `revoked` when the log holds `club_invitation.revoke` for the code, else `expired`,
  `used` (same rule as redemption, including a negative use count) or `active`.
- `public.admin_revoke_club_invitation(p_id uuid) RETURNS boolean`, ADMIN only: locks the
  row and sets `expires_at = now()`. Redemption (`join_club_by_invitation`,
  `redeem_coach_invitation`) and the public preview already refuse expired codes, so no access
  rule of the invitation feature changes and no column is added. Records the named action
  `club_invitation.revoke` (with `club_id`) through `private.write_admin_audit`, with the
  generic trigger row suppressed. A code that is already used or expired returns `false` and
  records nothing. Coaches who already joined stay in the club.
- Screen: section "Coduri de club" on `/admin/codes`: scope (active / all), search by code,
  club or creator, link to the club, "Anulează" with a confirmation. The Jurnal labels the
  action "Cod de club anulat".

## Out of scope (next PR)

- Bulk cleanup of expired and used codes.
- Recording which coach used which code (redemption only increments `current_uses` today).

## Verification

- `pwsh -NoProfile -File supabase/tests/admin-club-invitations/run.ps1` (replays every
  migration; list, states, revocation, log, no-op, redemption and preview after revocation,
  refusals for coach, club, disabled admin and anon).
- Vitest: `src/api/invite-codes/admin-club-invitations.test.ts`,
  `src/features/admin/invite-codes/ClubInvitationsSection.test.tsx`.
