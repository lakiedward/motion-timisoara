# Admin audit log foundation

Status: ordered by the project lead on 2026-12-15 (admin audit, item 1).
Migration `00170_admin_audit_log.sql`.

## Problem

`public.audit_logs` exists since 00001 with ADMIN-only RLS, but no admin action
writes to it (only `contact-form` does, with the service role). Any ADMIN could
also insert, edit or delete rows, so the table could not prove anything. New
admin features (club invitation codes, club approval and rejection, feedback
moderation) need one shared way to record who did what.

## Design

- **Append-only for clients.** The insert, update and delete policies are
  dropped and the privileges revoked from `anon` and `authenticated`. Only
  SECURITY DEFINER functions and the service role write rows. ADMIN keeps SELECT.
- **One writer:** `private.write_admin_audit(actor, action, entity_type,
  entity_id, details)` adds `metadata.source = 'admin'`. Admin RPCs call it.
- **Direct admin writes are covered by a trigger.** The panel still edits many
  tables directly under RLS. `private.audit_admin_write()` runs AFTER INSERT,
  UPDATE, DELETE on `profiles`, `coach_profiles`, `clubs`,
  `coach_invitation_codes`, `club_invitation_codes`, `courses`, `activities`,
  `camps`, `competitions`, `locations` and `sports`. It records a row only when
  the caller is an active ADMIN (`get_my_role()`), as `<table>.<op>`. For an
  update it stores the changed column names, never the values, so no personal
  data is copied into the log. A no-op update records nothing.
- **Named actions replace the generic row.** `approve_club` sets the
  transaction-local flag `motion.audit_explicit` around its update and records
  `club.approve` once; approving an approved club records nothing.
- **Service-role Edge functions** record for the calling admin through
  `public.log_admin_action_as(actor, action, entity_type, entity_id)`, executable
  by `service_role` only; it refuses an actor that is not an active ADMIN and a
  malformed action. `admin-set-user-enabled` records `user.enable` /
  `user.disable` after both the Auth ban and the profile change succeeded. A
  failed log write is logged on the server and does not undo the change.
- **Read path:** `public.admin_audit_log(p_before, p_before_id, p_entity_type,
  p_limit)` (ADMIN only, 1–100 rows, newest first, keyset on
  `(timestamp, id)`, admin rows only, with the actor's name).
- **Screen:** `/admin/audit` ("Jurnal", last item in the admin menu): read-only
  list of 25 rows per page, filter by type, "Mai vechi" for the next page, link to the edited
  record where an admin edit page exists.

## Out of scope

- Logging `create-managed-coach`, refunds and other Edge functions (next PRs,
  through `log_admin_action_as`).
- Retention: rows are kept; a retention rule needs an owner decision.
- IP address: the column stays empty.
- Reads of personal data are not logged.

## Verification

- `pwsh -NoProfile -File supabase/tests/admin-audit-log/run.ps1`: replays all
  migrations in an isolated Postgres and runs the contract (append-only, named
  and generic actions, no values in the log, readers, service-role path).
- `deno test --no-lock --node-modules-dir=none
  supabase/functions/admin-set-user-enabled/contract.test.ts`.
- Vitest: `src/api/audit`, `src/features/admin/audit`, admin navigation.

## Deployment

Migration 00170 and the `admin-set-user-enabled` deploy are applied by Dana
after the owner's card. Deploy the function after the migration: before it,
the RPC does not exist and the log write fails without blocking the change.
