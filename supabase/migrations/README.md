# Migrations

00234_moti_create_offer.sql (local only, not deployed). Requires 00203, camp pricing, course occurrences, active-account and offer ownership policies, and Storage. Apply before enabling chat creation. Run `pwsh -File supabase/tests/moti-create/run.ps1` on an isolated Docker host. The request UUID must survive uncertain responses. Courses and activities start inactive. Camps have standard visibility at save and require a cover before the final transaction. The first call reserves a server-generated path, the second checks Storage ownership and calls save_camp_offer. The private moti-covers bucket allows anonymous reads only for the current cover of a visible camp after commit. Deploy moti-cover (public GET using only the anonymous role), purge-expired-media and the updated client together after migration. Keep the reader available on rollback. Confirm scheduler, logs, gateway image headers and traffic capacity. Older clients will not display the new paths. Retry window in the same open tab (check offers after closing): UUIDv7 keys valid for 24 hours (+5 minutes tolerated clock lead), expired requests always refused even after receipt deletion. Daily purge expires receipts regardless of account status and retries up to five batches of 100 unlinked files older than 25 hours per run via Storage. Monitor net._http_response for HTTP 503 on incomplete cleanup and moti_lot_plin for backlog. A successful cron dispatch alone does not confirm deletion. Actual removal depends on worker cadence. Local SQL tests simulate Storage metadata. Verify real Storage API behavior in staging, including duplicate uploads, interrupted requests and cleanup of unlinked covers before release. Disable the client entry point before rollback, revoke RPC execution and new upload policies, and preserve receipts for outstanding requests. Never replay a pending request under a new key.

00233_course_capacity_nonnegative.sql (pending). Independent of 00222. Before applying, run `SELECT count(*) FROM public.courses WHERE capacity < 0;`. If nonzero, stop and resolve with the owners. No backfill. NULL and zero remain valid. No API type changes. Verify locally with `pwsh -File supabase/tests/course-capacity/run.ps1`.

00199_mcp_inbox_access.sql (pending, #585). Apply right after 00194 to 00198 with 00223, in the same window as the inbox UI and before the `mcp` function. Full order under 00193.
Requires Supabase Auth oauth_consents (id, user_id, client_id, granted_at, revoked_at).
Existing and new assistants have no inbox access by default. After disclosure in Connected assistants,
a first-party session can opt in one active OAuth grant for its current profile role. Pass the original
granted_at timestamp without rounding. Revoke with set_mcp_inbox_access(..., false).
Role changes, account closure and accepted history objections clear approvals. Revoked or replaced
OAuth grants no longer match. The existing hourly notification-expiry job removes stale records.
OAuth sessions must belong to the same user and client, be unexpired and start no earlier than
the active grant (auth.sessions.id, user_id, oauth_client_id, created_at, not_after). Browser alerts and device permissions remain outside MCP.
Rollback the Edge Function first. Keep the SQL gate in place to protect direct OAuth calls.

Applied in filename order. `00001`–`00014` were authored here first.
`00015`–`00019` were applied straight to the remote project and backfilled into git
on 2026-08-20; their SQL is byte-identical to `supabase_migrations.schema_migrations`
on the remote (verified by md5).

For a clean local replay, use the [disposable Supabase workdir](../../docs/agent-workflows.md#environment-and-supabase). The guards in `00132`, `00133` and `00138` check raw function text. They expect the production CRLF bodies originally applied from `00072` and `00073`.

| File | Remote `version` | Remote `name` |
|------|------------------|---------------|
| `00015_course_spots_remaining.sql` | `20260807100932` | `course_spots_remaining` |
| `00016_sport_default_photo.sql` | `20260810095021` | `sport_default_photo` |
| `00017_course_availability.sql` | `20260810133637` | `00015_course_availability` |
| `00018_course_availability_via_spots_remaining.sql` | `20260810133739` | `00015_course_availability` |
| `00019_announcement_views.sql` | `20260811091856` | `00016_announcement_views` |
| `00020_club_announcement_audience.sql` | `20260826091059` | `club_announcement_audience` |
| `00021_club_announcement_audience_ownership.sql` | `20260826094655` | `club_announcement_audience_ownership` |
| `00022_attachments_for_club_announcements.sql` | `20260826100816` | `attachments_for_club_announcements` |
| `00023_announcement_media_access.sql` | `20260826100903` | `announcement_media_access` |
| `00024_purge_expired_media_cron.sql` | `20260827083602` | `purge_expired_media_cron` |
| `00025_camps_owner_price_items_coaches.sql` | `20260827090944` | `camps_owner_price_items_coaches` |
| `00026_camp_spots_remaining.sql` | `20260827091825` | `camp_spots_remaining` |
| `00027_camps_owner_fixes.sql` | `20260827104930` | `camps_owner_fixes` |
| `00028_camp_enrollments_and_orphan_photos.sql` | `20260827112031` | `camp_enrollments_visibility` |
| `00037_camp_age_pricing.sql` | `20260902131801` | `camp_age_pricing` |
| `00038_camp_age_pricing_trigger_fix.sql` | `20260902132543` | `camp_age_pricing_trigger_fix` |
| `00039_camp_location.sql` | `20260902134657` | `camp_location` |
| `00040_child_qr_token.sql` | `20260902141147` | `child_qr_token` |
| `00041_camp_child_price_server_only.sql` | `20260908143741` | `camp_child_price_server_only` |
| `00042_transactional_attendance.sql` | `20260908205252` | `transactional_attendance` |
| `00043_coach_live_location.sql` | `20260910102002` | `coach_live_location` |
| `00044_coach_live_location_realtime.sql` | `20260910102008` | `coach_live_location_realtime` |
| `00045_camp_live_location_access.sql` | `20260910122700` | `camp_live_location_access` |
| `00046_camp_live_location_transaction.sql` | `20260910122706` | `camp_live_location_transaction` |
| `00047_camp_live_location_discovery.sql` | `20260910122711` | `camp_live_location_discovery` |
| `00080_admin_stats.sql` | `20261002115542` | `admin_stats` |
| `00081_restrict_sport_deletion.sql` | `20261007101003` | `restrict_sport_deletion` |
| `00088_admin_stats_coach_role.sql` | `20261014075237` | `admin_stats_coach_role` |

`00017` and `00018` are both kept on purpose: `00018` replaced `00017` in production
62 seconds after it was applied, and the ledger records what actually ran.

**Course package renewal validation (PR #473).** `validate-enrollment` v24
was deployed from commit `40b69120` to the Motion project
`ehdzafadshbaaghzdzdo`. The renewal validation response now
flags an open card payment for an ended package month. This release required
no database migration.

Supabase reported the function as ACTIVE with JWT verification enabled.
All 12 deployed source files matched the merged commit. The live endpoint
returned HTTP 401 for both a request without authorization and a request
with the public anon key. With isolated data, the handler returned
`renewal.openPayment.expiredMonth: true` for a card payment from the previous
month and omitted the flag for a current-month card payment and an expired
cash payment. Authenticated renewal with an expired payment remains
unverified in production.

To roll back the function, redeploy `validate-enrollment` from `9f6e99a9`
with JWT verification enabled.

`00043` and `00044` were applied on 2026-09-10 after the owner explicitly approved
both migrations, their access rules, the Edge deployment and temporary test data.
The `coach-live-location` Edge Function was deployed as version 1 with JWT verification.
All four location tables have RLS enabled and no direct authenticated SELECT grant;
the minute-based expiry cleanup job is active. Realtime sends empty private
invalidations, never coordinates. The app/native implementation and deployment
evidence are in `docs/superpowers/specs/2026-09-09-feature-320-live-location-app.md`.

Feature #320's camp extension adds three migrations applied on 2026-09-10 after
the owner explicitly approved all three bundles, Edge deployment and temporary
camp fixtures:

- `00045_camp_live_location_access.sql`: one-time camp arrival/departure,
  camp location targets and service-only access for authorized staff.
- `00046_camp_live_location_transaction.sql`: camp sharing with per-session consent,
  parent eligibility, replay protection and an eight-hour maximum per explicit start.
- `00047_camp_live_location_discovery.sql`: authorized active-session discovery for
  Announcements, private invalidations and camp-aware expiry/cleanup.

The remote ledger and `coach-live-location` ACTIVE version 2 with JWT verification
were checked after deployment. The extension uses typed Edge DTOs; database types
must match the deployed schema. Live Android/parent verification and fixture cleanup
are recorded in `docs/superpowers/specs/2026-09-09-feature-320-live-location-app.md`.
Migration/deployment approval does not replace final human UI/device acceptance.

`00155_manual_attendance_live_location.sql` (PR #480) was applied as remote version
`20261123181505` (`manual_attendance_live_location`) on 2026-11-23 after merge
`9c117fb5`. Course discovery and the location transaction use the same eligibility
rule: the parent's child has an active course enrollment and a `PRESENT` mark for
the occurrence. Point reads still require explicit consent. The migration record,
installed function bodies and authenticated execution grants were verified remotely.
The existing Edge function returned HTTP 401 for an unauthenticated request; its
source did not change. Course and camp access were exercised with isolated SQL data.

`00157_early_course_live_location.sql` (PR #485) was applied as remote version
`20261203093048` (`early_course_live_location`) on 2026-12-03 from merge `a90eaf0`.
It opens the course sharing window 30 minutes early. The new session column
`include_enrolled_parents` records coach consent to the broader course audience.
Point reads require the parent's consent and an active course enrollment. The
attendance rule still applies to shares started under the earlier contract.
Production verification matched the four installed function bodies, RLS and the
course-only constraint. The service-only access grants remain intact. Edge
Function `coach-live-location` v16 is active with JWT verification. All five
installed sources matched the merge, and a request without a token returned 401.
Netlify published `a90eaf0` at 09:32 UTC. The public attendance page serves the
updated bundle. Course and camp behavior were verified with isolated data.

`00158_mcp_action_log.sql` and `00159_delete_unused_location.sql` (branch `feat/mcp-server`) are applied remotely as `20261210100023` and `20261210100027`.
00158 adds `public.mcp_action_log`, the journal of changes made by AI assistants
through the `mcp` Edge Function: user, OAuth client, tool, target id, outcome.
Users insert and read only their own rows (ADMIN reads all); there is no update
or delete. The function also counts these rows for its limit of 60 changes per
10 minutes. 00159 adds `public.delete_unused_location(uuid)`, the atomic delete
used by the MCP tool `delete_location`: it locks the location and refuses it while
a camp or competition still uses it. Applying them is a live step that needs the
owner's approval; see `docs/superpowers/specs/2026-12-09-mcp-server-antrenori-cluburi.md`.

`00160_photo_upload_links.sql` (branch `feat/mcp-photos`) is applied remotely as `20261211140211`.
It does three things. First, `activity_photos` gallery paths may end in `.jpg`, `.png`
or `.webp`. Second, a trigger caps every course, camp and activity gallery at 12 photos
in the database (SQLSTATE 23514, HINT `gallery_full`); the parent row is locked, so
parallel inserts cannot pass the count. Third, it adds `public.photo_upload_links`,
short-lived links for one exact photo place, used by the MCP tool
`create_photo_upload_link` and the page `/incarca-poze/:linkId`. Owners read, use
(`used_at`, once, before `expires_at`) and delete only their own links. Inserts may set
only `place` and `target_id` and must pass `can_manage_photo_place`; `client_id` comes
from the caller's token. RPC `save_photo_upload` saves a photo through a link and checks
the link in the same transaction; RPC `add_gallery_photo` adds one gallery photo with its
position computed under a lock on that gallery; RPC `move_gallery_photo` reorders a
gallery in one transaction. All three are SECURITY INVOKER, so the table policies stay
the gate.
Applying it is a live step; see `docs/superpowers/specs/2026-12-10-mcp-poze.md`.

`00161_moti_guide_budget.sql` (branch `feat/moti-guide-backend`) is applied remotely as `20261214090352`.
It backs the `moti-guide` Edge Function (AI help for coaches and clubs).
`public.moti_budget_months` holds the global monthly AI budget in micro-USD (cap 5 USD,
CHECK forbids a higher cap), the 80 % alert time and `overrun_at`, which stops the month if a real cost ever passes its reservation. `public.moti_pilot` starts one active pilot stop: 40 model calls or 0.26 USD of cumulative reservations. `public.moti_rate_limits` holds
per-user counters (3 per minute, 20 per day), deleted with the account; neither table
stores question text. RLS is on with no policies and client roles have no grants.
`moti_reserve(uuid, bigint)` takes the rate slot, checks the pilot stop and reserves the amount in one
transaction with a conditional update on the month row, so parallel calls never pass
the cap; `moti_settle(date, bigint, bigint)` replaces a reservation with the real cost and sets `overrun_at` when it is higher; `moti_stop_month(date)` stops a month when that settlement fails.
All three are SECURITY DEFINER with `search_path = ''`, EXECUTE only for `service_role`.
Applying it is a live step; see `docs/superpowers/specs/2026-12-12-moti-guide-backend.md`.

`00162_moti_unconfirmed_calls.sql` (local branch `feat/moti-unconfirmed-calls`, after 00161) is applied remotely as `20261214090402`.
It adds `public.moti_calls` (month, amounts, state, times; no user or text): `moti_reserve` writes each
model call as `pending` in the same transaction as its reservation and allows one pending call at a
time, so a call whose confirmation never arrives blocks every instance (`busy`, then `unconfirmed`
after 30 s). `moti_settle(uuid, bigint)` replaces the month-based version and resolves a call once;
`moti_keep_call(uuid)` keeps the whole reservation for unknown outcomes; `moti_reconcile_call(uuid,
bigint)` is the manual reconciliation of an unconfirmed call. All SECURITY DEFINER, service_role only.
See `docs/superpowers/specs/2026-12-12-moti-unconfirmed-calls.md`.

`00163_free_organizer_accounts.sql` (PR #504) is applied remotely as `20261214145619`.
Coach and club accounts are free (owner decision 2026-12-14). `private.subscriber_has_access_at`
returns true for every well formed subscriber and `private.club_coach_limit` returns NULL, so
visibility, new enrollments, course renewals, package checkout and the club coach limit no longer
depend on `subscription_settings.launch_at`, a plan or a Checkout hold. Tables, triggers and rows
stay. Isolated test: `pwsh -NoProfile -File supabase/tests/run-free-organizer-accounts.ps1`.
Remote state on 2026-12-14 (read only): `launch_at` NULL, so the rules were already dormant.
Applied on 2026-12-14 from master `fe5932b9` as remote version `20261214145619`
(`free_organizer_accounts`) after the owner's approval. The ledger statement md5 equals the
blob (`49bc8a44d9e73622c52f8790fd3ff924`), both installed function bodies match the file,
and SECURITY DEFINER, `search_path = ''` and the existing grants are unchanged.

`00164_course_activity_age_limit.sql` (PR #508) — applied as `20261214165453` (`course_activity_age_limit`).
CHECK constraints on `courses` and `activities`: `age_from` and `age_to` are NULL or 0–25, and the
minimum is not above the maximum (owner decision 2026-12-14; camps already stop at 25, competitions
keep 0–120). Remote state on 2026-12-14 (read only): 0 courses and 0 activities, so nothing violates
them. Recount rows with an age above 25 or a reversed range right before applying.
Isolated test: `pwsh -NoProfile -File supabase/tests/run-course-activity-age-limit.ps1`.

`00165_enrollment_age_at_save.sql` (PR #508) — applied as `20261214165454` (`enrollment_age_at_save`).
It replaces the age check in
`save_enrollment_batch` under the existing offer and child row locks. Course and activity
checkout use the date in Europe/Bucharest and the current limits, including an inclusive
maximum of 25 when unset. No public type or grant changes. Isolated test:
`pwsh -NoProfile -File supabase/tests/run-course-package-checkout.ps1`.

`00166_course_activity_age_limit_99.sql` (PR #511) is applied remotely as `20261215104241`. Owner decision 2026-12-15
reverses the 25-year cap: it drops and re-adds the 00164 range constraints as 0–99 (the order
constraint stays) and edits only the default maximum in the 00165 save check, so a blank maximum
means no upper limit while explicit limits still apply. It stops if the deployed
`save_enrollment_batch` no longer contains the 00165 lines (checked read only on 2026-12-15: match;
0 courses or activities above 25). Publish `validate-enrollment`, `create-enrollment` and `mcp`
with it. Isolated tests: both scripts above.
Applied on 2026-12-15 from master `17f65833` as remote version `20261215104241`
(`course_activity_age_limit_99`) after the owner's approval. The ledger statement md5 equals the
blob (`d0293a4d29e50ca3bde289928cb4c3e6`); the four range constraints are 0–99 and validated,
`save_enrollment_batch` has the new maximum and no `LEAST`, and its grants are unchanged.
`validate-enrollment`, `create-enrollment`, `mcp` and `moti-guide` were published from the same commit.

`00167_location_country.sql` (PR #514) is applied remotely as `20261215111217`. It was applied after
00166 and 00168; it is independent of both. Adds
`locations.country` (ISO 3166-1 alpha-2, NOT NULL, default `RO`, CHECK `^[A-Z]{2}$`), so every
existing row and every old client stays Romanian. For other countries `county` is the free-text
region. Grants on `locations` are table-level, so nothing else changes. Checked on an isolated
PostgreSQL 16: an existing row becomes `RO`, `AT` is accepted, `at`, `AUT` and NULL are refused.
Applied on 2026-12-15 from master `54148220` as remote version `20261215111217`
(`location_country`) after the owner's approval. The ledger statement md5 equals the blob
(`6d4b578dbe024fb96dacb86f4a238eb7`); the column is NOT NULL with default `RO`, the CHECK is
validated and all 3 existing locations are `RO`. `mcp` and `moti-guide` were published from the same commit.

`00168_preview_club_invitation.sql` (PR #513) is applied remotely as `20261215104247`. Adds `public.preview_club_invitation(code)`,
SECURITY DEFINER, executable by anon and authenticated: it returns only `status`
(`valid`/`expired`/`used`/`invalid`) and the club name for the `/invitatie/:code` page. Redemption is
unchanged. Until it is applied, the page works without the club name. Isolated test:
`pwsh -NoProfile -File supabase/tests/club-invitation-preview/run.ps1`.
Applied on 2026-12-15 from master `17f65833` as remote version `20261215104247`
(`preview_club_invitation`) after the owner's approval. The ledger statement md5 equals the blob
(`c8fe42bc042b75f8eb0ff747a197c4b3`), the installed function body matches the file, and
SECURITY DEFINER, `search_path = ''` and EXECUTE for anon and authenticated are as in the file.

`00169_club_owned_by_coach.sql` (branch `codex/feat-club-owner-coach-db`) is applied remotely as `20261215132900`.
It comes after 00166 and 00168 (on master, applied remotely on 2026-12-15) and after 00167
(PR #514, applied remotely on 2026-12-15); it does not
depend on them. A COACH account may own a club through `clubs.owner_user_id`; `profiles.role`
stays COACH (spec `docs/superpowers/specs/2026-12-15-club-from-coach-account.md`). New
`private.caller_owns_club(uuid)` (owner and `caller_is_active()`, no client grants). Club rights
now follow ownership instead of the CLUB role in `camps_insert`, `competitions_insert`, the four
`camp_templates` policies, `save_camp_template`, `activity_attendance_roster` (the activity's coach,
or the owner of an approved club), `get_cash_payments`, `record_attendance_transaction` (a coach
owner records manual attendance on his club's other courses, never QR there; his own courses keep
QR), `private.is_camp_location_staff`, `private.location_session_audience` and the read/status
branch of `private.coach_live_location_transaction`. A coach who is only a member gains nothing;
CLUB accounts are unchanged. The `club_announcements` policies and `private.list_coach_live_locations`
already worked by ownership and are not redefined. `clubs_insert` (00011) is tightened to ADMIN
only: before, any signed-in user could insert a club owned by himself, which with ownership-based
rights would have given a PARENT or COACH club rights on a self-made club; clubs are created only by
`register-club` and `create_own_club` (service role). New `public.create_own_club(...)`, service_role
only: a COACH with a coach profile and no club gets a club pending approval, its sports and a
`club_coaches` row; no role change. Isolated test (replays every migration):
`pwsh -NoProfile -File supabase/tests/club-owned-by-coach/run.ps1`; add `-Baseline` to replay
without 00169 and check that CLUB, member and coach results were the same before.

`00170_admin_audit_log.sql` (branch `codex/feat-admin-audit-log`) is applied remotely as `20261215132904`.
It comes after 00167 (PR #514) and 00169 (PR #515), both on master. Makes `public.audit_logs`
append-only for clients (drops the ADMIN insert/update/delete policies and revokes those
privileges from anon and authenticated; SELECT for ADMIN stays; service-role writes such as
`contact-form` keep working). Adds `private.write_admin_audit`, the trigger
`audit_admin_write` on eleven admin-edited tables (records active-ADMIN writes with changed
column names only), `public.log_admin_action_as` (service_role only) and
`public.admin_audit_log` (ADMIN only). Replaces `approve_club` so it records `club.approve`.
Deploy `admin-set-user-enabled` after it. See `docs/superpowers/specs/2026-12-15-admin-audit-log.md`.
Isolated test: `pwsh -NoProfile -File supabase/tests/admin-audit-log/run.ps1`.

`00171_club_anaf_state.sql` (branch `codex/feat-club-owner-coach-edge`) is applied remotely as `20261215132905`.
Apply it after 00169 and 00170 (it does not depend on 00170). Adds
`clubs.anaf_verified_at` (timestamptz) and `clubs.anaf_checked_name` (text, at most 300 characters),
written only by the server after the ANAF lookup: `register-club` and the new `create-own-club`
Edge function. Like the `company_*` columns (00035) they have no column SELECT grant for anon or
authenticated; the owner reads them through `my_club()`, and the admin list (`admin_clubs()`) is
extended by the admin pair PR. New BEFORE INSERT/UPDATE trigger `clubs_anaf_state_guard`
(`public.guard_club_anaf_state()`): a client that is not an active ADMIN cannot set or change the two
columns (INSERT clears them, UPDATE raises 42501); service role and SECURITY DEFINER paths pass.
Replaces `public.create_own_club` from 00169 with an 11-argument version that takes
`p_anaf_checked_name` (NULL when ANAF was unreachable) before `p_sport_ids` and sets
`anaf_verified_at = now()` only when the name is given; the 10-argument signature from 00169 is dropped
(on live, 00169 and 00171 were applied together, so only the 11-argument version exists), EXECUTE stays service_role only. Replaces `get_card_payments_month()` with
`get_card_payments_month(p_as text DEFAULT NULL)`: NULL keeps the old rule by role, `'club'` for a
COACH reads the Stripe account of the club he owns (42501 when he owns none), `'coach'` for a CLUB
is refused (42501), any other value raises `INVALID_REQUEST` (22023); EXECUTE stays authenticated
only, and calls without arguments keep working. Publish `register-club`, `create-own-club`,
`stripe-connect`, `create-managed-coach`, `mark-cash-paid` and `moti-guide` with it (`register-club`
writes the new columns, so it must not be deployed before this migration). Isolated test:
`pwsh -NoProfile -File supabase/tests/club-owned-by-coach/run.ps1` (the `-Baseline` run removes 00169
and 00171).

`00172_admin_club_invitations.sql` (branch `codex/feat-admin-club-invitations`) is NOT applied remotely yet.
Apply it after 00170 (already applied remotely), whose `private.write_admin_audit` it calls. Adds
`public.admin_club_invitations(boolean)` and `public.admin_revoke_club_invitation(uuid)`, both ADMIN only
(EXECUTE for authenticated). Revocation sets `expires_at = now()` and records `club_invitation.revoke`;
no table, policy or redemption function changes. See
`docs/superpowers/specs/2026-12-15-admin-club-invitations.md`. Isolated test:
`pwsh -NoProfile -File supabase/tests/admin-club-invitations/run.ps1`.

`00173_camp_course_feedback.sql` (branch `codex/feat-camp-course-feedback-db`) is NOT applied remotely yet.
00172 is taken by `codex/feat-admin-club-invitations` (PR #522); the two are independent. Apply it after
00169 (`private.caller_owns_club`) and 00170 (`private.write_admin_audit`). Parent feedback, PR 1 of spec
`docs/superpowers/specs/2026-12-15-camp-course-feedback.md`. Adds `public.feedback_rounds` (one round per
parent per offer: `offer_kind` CAMP/COURSE with `camp_id` or `course_id`, `round_number`, `opens_at`,
`closes_at`, `dismissed_at`) and `public.feedback_answers` (score 1–5, `liked_text`/`change_text`/`value_text`
at most 500 characters, `would_recommend` YES/NO/UNSURE, `hidden_at`; unique per round and parent). RLS:
SELECT only, for the parent (own rows), the offer's organizer and active ADMIN; no client writes.
RPCs (EXECUTE for authenticated, not anon): parent `my_open_feedback_rounds()`, `submit_feedback_answer(...)`,
`dismiss_feedback_round(uuid)`, `my_feedback_answers()`; organizer `list_offer_feedback(kind, id, include_hidden)`
(owner = club owner, including a COACH who owns the club, or the coach of an offer without a club; assigned
coach = `courses.coach_id` or an accepted `camp_coaches` row, read only; ADMIN) with parent name and averages
per offer and per round number; `set_feedback_answer_hidden(uuid, boolean)` (owner or ADMIN) and
`admin_delete_feedback_answer(uuid)` (ADMIN, both admin actions go to the audit log). Errors carry a Romanian
message and a stable `HINT` (`feedback_parent_only`, `feedback_round_not_found`, `feedback_already_sent`,
`feedback_not_open`, `feedback_closed`, `feedback_not_enrolled`, `feedback_invalid_score`,
`feedback_text_too_long`, `feedback_invalid_field`, `feedback_forbidden`, `feedback_answer_not_found`,
`invalid_request`). pg_cron job `feedback-rounds-daily` (`15 22 * * *` UTC) runs
`private.run_daily_feedback_jobs()`: camp rounds open at 00:00 Bucharest the day after `period_end` for 14
days; a course round opens once the parent's children with an ACTIVE enrollment were PRESENT at 6 distinct
started sessions of the course, then every 3 months while enrolled, each for 14 days; answers older than 24
months and rounds closed more than 24 months ago are deleted. A trigger erases a parent's feedback when
`profiles.deleted_at` is set (soft account deletion). No push is enqueued yet (PR 2). Isolated test (replays
every migration): `pwsh -NoProfile -File supabase/tests/camp-course-feedback/run.ps1`.

`00174_admin_feedback_list.sql` (branch `codex/feat-admin-feedback-list`) is NOT applied remotely yet. Apply it
after 00173 (it reads `feedback_answers.hidden_by` and `feedback_rounds`), in the same release as the feedback
feature. Adds `public.admin_feedback_answers(query, offer_kind, hidden_only, max_score, before, before_id, limit)`:
ADMIN only (EXECUTE for authenticated, not anon), read only, newest first with keyset paging on
`(created_at, id)`; search over offer title, club name and the parent's name or email (the email is never
returned). No table, policy or grant on the feedback tables changes. See
`docs/superpowers/specs/2026-12-15-admin-feedback-list.md`. Isolated test (replays every migration):
`pwsh -NoProfile -File supabase/tests/admin-feedback-list/run.ps1`.

`00175_feedback_round_push.sql` (branch `codex/feat-feedback-parent`) is NOT applied remotely yet.
Apply it after 00173 (it does not depend on 00172 or 00174; 00174 touches neither push nor feedback_rounds). Parent feedback, PR 2 of spec
`docs/superpowers/specs/2026-12-15-camp-course-feedback.md`: one push to the parent when a feedback round
opens, through the existing outbox (00057/00110). Allows `private.push_events.source_type = 'feedback_round'`;
new AFTER INSERT trigger `capture_feedback_round_push` on `public.feedback_rounds`
(`private.capture_feedback_round_push()`) adds one event per round (the job's ON CONFLICT DO NOTHING fires no
trigger for an existing round, and `push_events_initial_idx` forbids a second event), held until 10:00
Bucharest when the round opens between 20:00 and 10:00 and expiring after 24 hours or when the round closes.
New `private.feedback_push_message(...)`; `private.push_message(...)` is replaced with one extra branch that
delegates to it: the round must belong to the receiver, be open, not dismissed, not answered, and the parent
still enrolled; otherwise the delivery is skipped. Payload kind `feedback`, `entityId` = round id, path
`/account/pareri/<round id>`. Only opted-in parent devices receive it (unchanged preference rules). No email,
no public table or RPC change (types unchanged). Ship with the `dispatch-push` Edge function (accepts the new
kind), the web app/service worker and an Android build that knows the kind; older Android builds drop the
payload silently. Isolated test: `pwsh -NoProfile -File supabase/tests/camp-course-feedback/run.ps1`.

00176 (`codex/feat-admin-club-rejection`, PR #531) is held by an open branch: club rejection and approval withdrawal
(adds `clubs.rejected_at`, `rejected_by`, `rejection_reason`, `rejection_kind`; redefines `approve_club` and
`admin_clubs`; does not touch `offer_listed`).

`00176_club_rejection.sql` (branch `codex/feat-admin-club-rejection`) is NOT applied remotely yet. Apply it
after 00170 (already applied remotely), whose `private.write_admin_audit` it calls. 00174 is in master
and 00175 is taken by PR #527; the three are independent. Adds `clubs.rejected_at`, `rejected_by` (`ON DELETE SET NULL`
to `profiles`), `rejection_reason` (10–500 characters) and `rejection_kind` (`REJECTED` or `WITHDRAWN`), with
checks that the four are set together and never on an approved club. SELECT on the four columns is revoked
from anon and authenticated; the owner reads them through `my_club()`, the admin through `admin_clubs()`
(recreated with `rejected_at`, `rejection_kind`, `rejection_reason`, `rejected_by_name`). `guard_club_approval`
also protects the new columns. New ADMIN-only RPCs (EXECUTE for authenticated): `reject_club(uuid, text)` for a
pending club (HINT `club_already_approved` otherwise) and `unapprove_club(uuid, text)` for an approved one
(clears the approval, HINT `club_not_approved` otherwise); a bad reason gets HINT `club_rejection_reason`.
Both write `club.reject` / `club.unapprove` to the audit log; `approve_club` clears the rejection. After a
withdrawal the club's offers close through 00177 (`offer_listed` and the enrollment/payment triggers); apply
00177 with or before 00176.
See `docs/superpowers/specs/2026-12-15-admin-club-rejection.md`. Isolated test:
`pwsh -NoProfile -File supabase/tests/admin-club-rejection/run.ps1`.

`00177_club_approval_gate.sql` (branch `codex/fix-unapproved-club-offers`) is NOT applied remotely yet.
Independent of 00174–00176. Offers of a club with `approved_at IS NULL` (pending, or approval withdrawn) are
no longer public and take no new enrollment or checkout; offers with `club_id IS NULL` are unchanged.
Adds `private.offer_club_approved(uuid)` (not executable by clients). Replaces `public.offer_listed` (00116;
same signature, SECURITY DEFINER, `search_path`, grants) so its public branch also needs an approved club; the
COACH/CLUB/ADMIN branch and the parent's own-enrollment branch stay, so organizer panels, admin and the parent's
existing enrollments and payments read as before. Adds `public.enrollment_offer_club_approved(kind, entity_id)`
(service_role only), used by `validate-enrollment`, `create-enrollment` (including renewals and packages),
`validate-`/`create-competition-registration`, `create-payment-intent` and `create-checkout-session`, which answer
409 `{ code: "CLUB_NOT_APPROVED", error: "Clubul organizator nu este aprobat momentan. Înscrierile sunt oprite." }`.
New BEFORE INSERT triggers `enforce_enrollment_club_approved` on `enrollments` and
`enforce_payment_club_approved` on `payments` raise 23514 with DETAIL `CLUB_NOT_APPROVED`, so every checkout RPC
(enrollment batch, competition registration, course renewal) refuses new rows; existing rows are never updated.
Deploy those six Edge functions after the migration. Isolated test (replays every migration):
`pwsh -NoProfile -File supabase/tests/club-approval-gate/run.ps1` (`-Baseline` replays without 00177 and
expects the contract to fail).

`00178_viewer_helpers_active_account.sql` (branch `codex/fix-viewer-active-account`) is NOT applied remotely yet.
Apply it after 00116 (which created the two helpers) and 00129 (`private.caller_is_active`). It is independent of
00175–00177: 00177 redefines `offer_listed` but keeps calling the helpers, so either order works. Replaces
`private.viewer_reads_all_organizers()` and `private.viewer_enrolled_offers()` so both also require
`private.caller_is_active()`: a disabled (`enabled = false`) or soft-deleted (`deleted_at` set) COACH, CLUB or ADMIN
no longer reads offers, clubs and coach profiles of organizers without access through `offer_listed`,
`club_listed` and `coach_listed`, and such a parent no longer reads them through their enrollments. Signatures,
SECURITY DEFINER, `search_path = ''` and privileges (no EXECUTE for PUBLIC, anon, authenticated) are unchanged;
the `*_listed` functions, policies and owner branches are not redefined. Real effect today: every organizer has
access (00163), and with 00177 on master the offers of an unapproved club (`approved_at IS NULL`) are visible
only through these two branches, so the fix hides those courses, camps, activities and competitions from disabled
or soft-deleted organizers and parents (a parent's enrolled course stays visible through
`my_children_course_ids()`, which does not check the account). It also closes the hole for a return of the
subscription rules. Isolated test (replays every migration; part 1 checks the unapproved club with the master
rules, part 2 restores the 00107 access rule to create an organizer without access):
`pwsh -NoProfile -File supabase/tests/viewer-active-account/run.ps1`; `-Baseline` replays without 00178 and
expects the first failure `unapproved club: inactive organizer 11 reads none of its offers`.

`00179_feedback_push_title_and_not_found.sql` (branch `codex/fix-feedback-push-and-status`) is NOT applied remotely
yet. Apply it after 00173 and 00175 (both applied remotely); independent of 00176–00178. Replaces
`private.feedback_push_message` so a camp or course name longer than 60 characters is cut at the last whole word
(trailing spaces and punctuation dropped, then "…"; when that keeps fewer than 30 characters it is cut at 59), and
runs of white space become one space; the body still fits the 200 UTF-16 units of dispatch-push. Replaces
`submit_feedback_answer`, `dismiss_feedback_round`, `set_feedback_answer_hidden` and `admin_delete_feedback_answer`
so "not found" raises SQLSTATE `PT404` (PostgREST answers HTTP 404) instead of `P0002` (HTTP 500); message and
HINT are unchanged. Signatures, SECURITY DEFINER, `search_path` and grants are unchanged; types do not change.
Isolated test: `pwsh -NoProfile -File supabase/tests/camp-course-feedback/run.ps1`.

`00180_club_resubmit.sql` (branch `codex/feat-club-resubmit`) is NOT applied remotely yet. Apply it after 00176
(rejection columns, `guard_club_approval`) and 00169/00170 (`private.caller_owns_club`, `audit_logs` use).
Adds `public.resubmit_club(uuid)` (EXECUTE for authenticated and service_role): the active owner of a rejected
or withdrawn club (CLUB account or owning coach) moves the current rejection to the new
`private.club_rejection_history` (RLS on, no client grants, cascades with the club), clears the rejection so
the club is pending again in the admin list, and writes `audit_logs` action `club.resubmit` with source `owner`
(no reason text). Errors: `22023/invalid_request`, `PT404/club_not_found`, `42501/club_forbidden`,
`P0001/club_not_rejected` (pending, already resubmitted, or approved). Replaces `guard_club_approval` with the
00176 rule plus one exception: the owner may clear a rejection only when the same transaction wrote its history
row. Types: `resubmit_club` added. Isolated test: `pwsh -NoProfile -File supabase/tests/admin-club-rejection/run.ps1`
(`resubmit.sql` runs after `contract.sql`).

`00181_feedback_organizer_inbox.sql` (branch `codex/feat-feedback-organizer`) is NOT applied remotely yet. Apply it
after 00173 (feedback tables, `private.caller_feedback_access`); independent of 00174–00180. Adds
`private.feedback_offer_reads` (per account and offer, when the account last opened the answers; RLS on, no client
grants, cascades with the profile), `public.my_offer_feedback_summary()` (offers the caller reads as OWNER or COACH:
title, visible answers, average, new visible answers since the last visit, latest answer; admin access alone returns
nothing) and `public.mark_offer_feedback_seen(text, uuid)` (any account with access; 42501 otherwise). Both refuse
anonymous and inactive accounts. EXECUTE for authenticated and service_role. No existing object changes; both
functions are added to `database.types.ts`. Isolated test: `pwsh -NoProfile -File
supabase/tests/camp-course-feedback/run.ps1` (`organizer.sql` runs after `contract.sql`).

`00182_admin_audit_owner_resubmit.sql` (branch `codex/feat-admin-audit-owner-resubmit`) is NOT applied remotely
yet. Apply it after 00170 (applied remotely); it does not need 00180 (before 00180 there are no
owner rows to show), so either order works. 00180's header says the
Jurnal does not show owner rows; from 00182 on it shows the club.resubmit ones. Drops and recreates `public.admin_audit_log(...)` with the same arguments, ADMIN
check, paging, entity filter and grants, plus a last column `source`; besides the `source = 'admin'` rows it now
returns owner rows with action `club.resubmit` (no other non-admin rows), so the admin "Jurnal" page shows the
owner's request for a new review marked "Cerut de proprietar". Adds the partial index
`audit_logs_owner_resubmit_idx`. Types: `admin_audit_log` returns `source`. Isolated test:
`pwsh -NoProfile -File supabase/tests/admin-audit-log/run.ps1`.

`00183_admin_clubs_previous_rejection.sql` (branch `codex/feat-admin-club-rejection-history`) is NOT applied
remotely yet. Apply it after 00180, whose `private.club_rejection_history` it reads; independent of 00181 and
00182. Drops and recreates `public.admin_clubs()` with the same ADMIN check, rows, order and grants as 00176,
plus the latest history row of each club: `previous_rejection_kind`, `previous_rejection_reason`,
`previous_rejected_at`, `previous_rejected_by_name`, `resubmitted_at` and `resubmit_count` (0 without history).
The admin "De aprobat" list shows them for a resubmitted club. Types: `admin_clubs` returns the six columns.
Isolated test: `pwsh -NoProfile -File supabase/tests/admin-club-rejection/run.ps1` (checks in `resubmit.sql`).

`00184_feedback_push_cut_and_round_state.sql` (branch `codex/fix-feedback-push-and-direct-round`) is NOT applied
remotely yet. Apply it after 00179 (push body cut); independent of 00180–00183. Replaces
`private.feedback_push_message` so the cut looks inside the first 61 characters: a name whose 61st character is a
space keeps its first 60 characters whole instead of losing the last word; all other cut rules are unchanged. Adds
`public.my_feedback_round_state(uuid)` (STABLE, SECURITY DEFINER, `search_path = ''`, EXECUTE for authenticated
only): for a round of the calling parent it returns `answered`, `not_open`, `closed`, `not_enrolled`, `dismissed`
or `open`; a round of another parent and an unknown id both raise `PT404/feedback_round_not_found` (HTTP 404), a
null id `22023/invalid_request`, a caller that is not an enabled parent `42501/feedback_parent_only`. Types:
`my_feedback_round_state` added. Isolated test: `pwsh -NoProfile -File supabase/tests/camp-course-feedback/run.ps1`
(`round-state.sql` runs after `organizer.sql`).

`00185_admin_clubs_owner.sql` (branch `codex/feat-admin-club-search-owner`) is NOT applied remotely yet. Apply it
after 00183, whose `admin_clubs()` it recreates with the same ADMIN check, rows, order, grants and columns, plus
`owner_user_id`, `owner_name`, `owner_email` and `owner_role` of the account that owns the club; independent of
00184. The admin club list can then be searched by owner name or email. Types: `admin_clubs` returns the four
columns. Isolated test: `pwsh -NoProfile -File supabase/tests/admin-club-rejection/run.ps1` (checks in `owner.sql`).

`00186_admin_payments_actual_receiver.sql` (branch `codex/fix-admin-payment-receiver`) is NOT applied remotely
yet. Apply it after 00124, whose `get_admin_payments(from, to)` it drops and creates again with the same ADMIN check,
interval check, rows, order and grants. "Banii merg la" in Admin → Plăți now names the account that received the
money: a card payment with a Connect destination is matched by `stripe_account_id` to the offer's club or coach
(then to any club or coach with that account, else "Cont Stripe necunoscut"); a card payment without one stays
"Motion România"; a cash payment follows `payment_recipient` of the course or activity (camps and competitions:
their club, else their coach). New last column
`receiver_kind` (PLATFORM, CLUB, COACH, UNKNOWN), used by the refund text. Types: `get_admin_payments` returns
`receiver_kind`. Isolated test: `pwsh -NoProfile -File supabase/tests/run-admin-payments-refunds.ps1`.

`00187_admin_payments_commission.sql` (branch `codex/feat-admin-payment-commission`) is NOT applied remotely yet.
Apply it after 00186, whose `get_admin_payments(from, to)` it drops and creates again with the same checks, rows,
order, receiver and grants, plus `platform_fee_amount` and `organizer_payout_amount` (`payments.platform_fee_amount`
and `payments.coach_payout_amount`, bani; NULL when the payment has none). The payment detail in Admin → Plăți shows
them as "Cost Stripe reținut de platformă" and "Ajunge la organizator", shown as "cel mult" / "cel puțin" with one note while
the Stripe fee is not settled. After a refund the organizer amount drops by the whole refunded amount: the destination charge transfers the full
amount, `reverse_transfer` takes the refund back from it and the application fee is not refunded, so a full refund
leaves the organizer at minus the Stripe cost.
Types: `get_admin_payments` returns both. Isolated test: `pwsh -NoProfile -File supabase/tests/run-admin-payments-refunds.ps1`.

`00188_child_health_consent.sql` (branch `codex/child-health-consent`) is NOT applied remotely yet. Apply it after
00106 (it recreates `delete_my_account()` with the same body plus the consent clean-up); independent of
00184–00187. Apply it in the same release as the child form UI that asks for the consent: from this migration
on, saving `allergies`, `medical_notes` or `dietary_restrictions` without consent fails with
`23514/children_health_requires_consent`. Adds `children.health_consent_at` and `health_consent_version`
(written only by the server, clients get `42501/health_consent_server_only`) and
`public.set_child_health_consent(uuid, boolean, text)` (SECURITY DEFINER, `search_path = ''`, EXECUTE for
authenticated only; parent of the child only: `42501/health_consent_parent_only`, `P0002/child_not_found`,
`22023/invalid_request`, also for any text version other than the current `1.0`; returns the server consent time, NULL after withdrawal). Adds the append-only
`public.child_consent_events` and, for variant A, `public.child_health_pending`: existing health values move
there (parent and admin read them), the fields in `children` are emptied, and a pg_cron job
(`child-health-pending-daily`, 22:30 UTC) deletes rows older than 30 days. `delete_my_account()` also removes
consent events and pending data and clears the consent columns. Types: the two tables, the two columns and
`set_child_health_consent`. Isolated test: `pwsh -NoProfile -File supabase/tests/child-health-consent/run.ps1`
(replays every earlier migration, seeds health data, then applies 00188).

`00189_child_health_reminder.sql` (branch `codex/child-health-reminder`) is NOT applied remotely yet. Apply it
after 00188, whose `child_health_pending` it reads. Adds `public.child_health_reminder_log` (one row per parent,
primary key `parent_id`; status, attempts, provider id; no email address and no health data; service role only)
and `public.call_send_health_consent_reminders()`, called hourly 08:05-17:05 UTC by pg_cron `child-health-reminders`.
It calls the Edge Function `send-health-consent-reminders` only when a pending row is due within 7 days and its parent has no final reminder row.
The function sends Livia's approved reminder once per parent through Resend (same sender as the subscription
emails), listing every affected child, with the deletion date in Romanian time. It sends only when
`HEALTH_REMINDER_EMAILS_MODE` is `test` (addresses in `SUBSCRIPTION_EMAILS_TEST_RECIPIENTS`) or `live`; unset
means off. A failed send is retried at the next hourly runs, at most 3 attempts, all within the 24 hours of the first attempt's Resend idempotency key. Isolated test: the
`child-health-consent` suite applies 00189 after 00188 (`reminder.sql`). Retention: pg_cron `child-health-reminder-log-daily` (22:40 UTC) deletes a finished reminder row 30 days after the send or the last attempt, unless the parent still has pending data.

`00190_admin_refund_audit.sql` (branch `codex/feat-admin-refund-audit`) is NOT applied remotely yet. Apply it
after 00119, 00170 and 00182; it does not depend on 00187–00189. The trigger
`payment_refunds_admin_audit` writes `payment.refund` to `audit_logs` (through `private.write_admin_audit`) when a
refund started by an admin becomes succeeded: cash at once, card when admin-refund-payment or the Stripe webhook
settles it. The row names the admin and the payment or subscription invoice, with amount, currency, method and
`refund_kind` (total or partial); the reason is not copied. A refund that Stripe reports as succeeded and later
as failed or canceled adds a second row, `payment.refund_fail` (`refund_kind` failed), shown as "Rambursare eșuată
în Stripe". `admin_audit_log(...)` is dropped and created again
with a new last column `details` (refund amount and kind, NULL for other actions); Admin → Jurnal shows
"Rambursare totală" / "Rambursare parțială" / "Rambursare eșuată în Stripe" with the amount. Types:
`admin_audit_log` returns `details`. Isolated test: `pwsh -NoProfile -File supabase/tests/run-admin-payments-refunds.ps1`.

`00191_payment_partial_refund_status.sql` (branch `codex/payment-partial-refund-status`) is NOT applied remotely
yet. Apply it after 00190 (it does not depend on 00187-00190). A partially refunded
payment now has `payments.status = 'PARTIAL'` (before it stayed `SUCCEEDED`), a fully refunded one `REFUNDED`, and
one with no succeeded refund left goes back to `SUCCEEDED`: `private.refresh_refunded_total` (latest 00119). The
readers that meant "collected" accept PARTIAL too, with bodies otherwise identical: `begin_payment_refund` (00119,
a second partial refund), `get_card_payments_month(p_as)` (00171), `get_cash_payments()` (00169) and the ACTIVE
replay check of `save_enrollment_batch` (00149, replaced in place like 00165; stops if the text changed). Existing
payments are corrected once from `amount_refunded`. Edge Functions and the app treat PARTIAL as paid (checkout,
payment intent, renewal replay, MCP cash list, parent payment state, admin refundable amount). Isolated tests:
`supabase/tests/run-admin-payments-refunds.ps1` (statuses and the correction of existing rows) and
`supabase/tests/club-owned-by-coach/run.ps1` (monthly card total with a PARTIAL payment) and
`supabase/tests/run-course-package-checkout.ps1` (a PARTIAL card enrollment still replays).

`00192_child_health_pending_blank_whitespace.sql` (branch `codex/child-health-blank-whitespace`) is NOT applied
remotely yet. Apply it after 00190 (it only needs 00188), in the same release as 00188 and 00189. 00188 kept a health field that held only tabs
or line breaks (btrim removes only spaces) as pending data; 00192 empties such fields in `child_health_pending` and
deletes a row left with no field. Real text is unchanged and a second run changes nothing. Isolated test: the
`child-health-consent` suite applies 00192 last (`whitespace.sql`).

00193_notification_inbox.sql (pending). Order of the notification history release: 00193 at any time before the site; then the site with the inbox and the privacy policy (#581 with #583); right after it 00194 to 00198 with 00223 in one transaction; then 00199 at once. Everything after 00193 runs in the same window. Steps in `supabase/releases/notification-history/README.md`. Private recipient and current role only. Service history for up to 30 days to cover a monthly course cycle, hourly purge and account cleanup. No push required. Test with supabase/tests/inbox/run.ps1.

00194_notification_events.sql (pending). After 00193. Service events and minute import of due push sources, independent of devices. Test with supabase/tests/inbox/run.ps1.

00195_notification_web.sql (pending). After 00194. Generic web pushes for enabled devices only. Deploy dispatch-push and the common UI with this migration. Test with supabase/tests/inbox/run.ps1.

00196_notification_objection.sql (pending). After 00195. Only the database owner may call private.apply_history_objection(account_id) after acceptance for the entire history. Never use for a pending or partial request. Retain just the profile ID until account deletion or an explicitly approved resumption (separate procedure required before resuming, including a cutoff against old imports and fresh browser consent). No source deletion, global push change or recall of already handed-off messages. Test with supabase/tests/inbox/run.ps1.

00197_web_push_gate.sql (pending). Apply 00194 through 00198 together with dispatch-push paused. 00195 revokes prior browser bindings and scrubs their tokens. 00196 enforces accepted objections. 00197 disables browser activation, queueing, claiming and preparation, removes leftover web deliveries and leaves history and Android preferences alone. No client override. Only isolated rollback fixtures simulate availability. A future release needs approval and fresh browser consent. Already handed-off deliveries cannot be recalled.

00198_service_history_only.sql (pending). Release 00194–00198 and 00223 as one transaction right after the site with the inbox is public, with dispatch-push suspended and running imports drained; then 00199 at once. The pending 00194 filters even the first batch. For existing installs pause notification-import before upgrade, apply 00198 after 00197 and resume imports only after commit. Keep web off. Only parent course/camp publication notices and their derived web queues are removed. Android and original events are unchanged. Test with supabase/tests/inbox/run.ps1.

00200_subscription_cancellation_time.sql (pending, independent of 00199). Apply before deploying send-subscription-emails. Records entry into cancellation for email eligibility. Records the first local FAILED invoice status independently of invoice creation. Existing cancellations and failures stay undated and excluded. Test with supabase/tests/inbox/run.ps1. Set SUBSCRIPTION_EMAILS_LIVE_FROM to the actual UTC cutover (YYYY-MM-DDTHH:mm:ss.sssZ) before live processing.

00203_camp_deposit.sql (pending, 00201 and 00202 reserved independently). Apply before validate-enrollment, create-enrollment and mark-cash-paid, then release the matching web, admin and MCP clients before enabling any offer. OFF by default. FIXED uses source minor units, PERCENT uses integer percent, rounded per participant before conversion to RON. CASH only. A deposit reserves the seat (PENDING), the balance activates it (SUCCEEDED payment). Existing payments retain their terms. Admin actions payment.deposit and payment.balance record the installment amount. Preserve the existing report date windows. Disable new deposits via OFF, keep existing installment processing until settled. No gateway changes. Isolated verification with pwsh -File supabase/tests/camp-deposit/run.ps1.

00212_camp_deposit_refund.sql (pending). Apply after 00203 and before enabling any deposit. It works before or after 00209 and 00210. An administrator can refund a fully paid two-installment camp, in part or in full. A status or refunded total change outside the definer functions is accepted only when it matches the succeeded rows of payment_refunds. Paid dates, deposit and amount stay frozen. Returning only a deposit needs 00215; keep every deposit OFF until both are applied. Verify with pwsh -File supabase/tests/camp-deposit-refund/run.ps1.

00214_offer_file_cleanup.sql (pending). Independent of every pending migration; it also applies directly over the production schema of 2026-12-25 (without 00193 to 00199, 00219 and 00223). **Apply the migration first, approve the list, then deploy `clean-deleted-files`.** The migration queues the folders of offers deleted earlier, and the child photos older than a day that no child of an active parent uses, but only the Edge Function removes files. Read the list with `SELECT DISTINCT cleanup.bucket_id, file.name FROM private.file_cleanup cleanup CROSS JOIN LATERAL private.unused_files(cleanup.bucket_id, cleanup.prefix) file ORDER BY 1, 2`, get it approved, then deploy the function with `verify_jwt = true`; until then its scheduled call gets 404 and changes nothing. Deleting a course, activity, camp or competition, from the site, MCP or Moti, records its folders in `private.file_cleanup` in the same transaction. A refused deletion records nothing. The function takes 20 folders at a time and removes their files through the Storage API. A refused folder is tried again after 15 minutes, then later each time, at most once a day, and does not hold back the others. `private.file_references` lists every place that can use or link a file: offers, templates, galleries, routes, announcements, profiles, clubs, locations, registrations, feedback, ratings and accepted rules, with `/`, `%2F` or `%252F`. A new column that can hold such a link outside the offer tables must be added there. The same queue covers the photo of a child whose photo, profile or account was removed. Covers and gallery photos of courses, activities and camps must now be stored in the offer's own folder, as competitions already require; a camp may also keep the cover made by Moti, `<camp>/moti/cover.jpg` in `moti-covers`, which `expire_moti_uploads()` removes after the camp is deleted. Who may delete an offer does not change. To roll back, unschedule `clean-deleted-files` and drop the triggers named `*_clean_*`. Verify with `pwsh -File supabase/tests/offer-file-cleanup/run.ps1`.

00215_camp_deposit_only_refund.sql (pending). Apply after 00203 and 00212; independent of 00209, 00210, 00213 and the inbox migrations. `cancel_camp_enrollment(enrollment, reason, withdrawn_by)` is for deposit enrollments only. The parent or the adult participant can cancel until the day before the first day, the organizer until the last day and an administrator at any time, with a reason; an administrator must say who withdrew (`PARTICIPANT` or `ORGANIZER`). When the organizer withdrew, everything still held is recorded as a `pending` refund (to be returned) and becomes `succeeded` only through `confirm_camp_refund(refund)`, called by the organizer or an administrator. When the participant withdrew, nothing is returned automatically: an administrator decides, because the accepted conditions set the kept amount. `retain_camp_deposit(enrollment, amount, reason)` records the decision to keep what is still held; the amount must match the undecided one, and a later refund lowers it. If the organizer cancels after that decision, the amount becomes undecided again and the earlier decision stays in the history; a decision taken after the organizer's cancellation is final. `begin_payment_refund` accepts a deposit whose balance is unpaid only after that cancellation. The payment keeps status PENDING: `amount` is the full price, so PARTIAL or REFUNDED would count the unpaid balance as collected. `camp_cancellations` keeps who, in which role, when and why, including an organizer cancellation that comes after the participant's; clients read it only through `get_camp_cancellations()`, whose `history` lists every cancellation, refund and confirmation. Names and refund reasons are hidden from the participant. The participant's own reason is erased with the account. Administrator actions are logged as `enrollment.cancel`, `enrollment.retain` and `payment.refund`, without the reason. `delete_my_account()` no longer marks a collected deposit FAILED. Deleting the account also clears the reason of every withdrawal made for the participant, whoever wrote it, and the reason of a reopened decision; amounts, dates and the reason of a decision still in force stay. Repeated calls change nothing and the seat is released once. Verify with `pwsh -File supabase/tests/camp-deposit-refund/run.ps1`.

00213_competition_account_deletion.sql (pending). Independent of 00203, 00209, 00210 and 00212, so it can be applied before or after them. `delete_my_account()` keeps its body. An adult with a retained competition registration can delete the account. The exact birth date is removed from `competition_registrations` and from the saved price in `payments`, whose `priceVersion` is recomputed without it. The registration guard accepts only that removal and a deferred trigger requires the account to be deleted in the same transaction. The age at registration, category, price, payment and podium row stay. Cancelled registrations are already absent from the public podium. Verify with `pwsh -File supabase/tests/account-deletion-competition/run.ps1`.

00217_refund_snapshot_names.sql (pending). Independent of every pending migration; it also applies directly over the production schema of 2026-12-25 (without 00193 to 00199, 00219 and 00223). A refund kept the child's name in `payment_refunds.description_snapshot` and the payer's name in `payer_snapshot`, and both stayed after the account was deleted. A trigger now keeps only the enrollment type in the description of every enrollment refund and always leaves `payer_snapshot` empty, whichever function writes them; the billing name stays on the payment. Account deletion therefore does not touch refunds, so it cannot block a refund that is being confirmed. `admin_name` is cleared when the account of the person who recorded the refund is closed (`deleted_at`) or removed (`admin_user_id` becomes NULL). Existing rows get the same treatment. Subscription refunds keep the subscriber name; amounts, reasons and the admin audit log do not change. Apply it before merge and before publishing the account deletion texts. Verify with `pwsh -File supabase/tests/refund-snapshot-names/run.ps1`.

00218_child_delete_history_guard.sql was applied as `20261219085503` on 2026-12-19, before 00203. Its ledger md5 `3ebcc9e5…` differs from the file (`7c147551…`) only because `SET LOCAL lock_timeout = '5s';` was added as the first line; the SQL is identical. Deleting a child used to cascade to enrollments, payments, attendance and results. A BEFORE DELETE trigger now refuses the delete, for every role and path, when the child has collected money, a deposit, a refund, a started card payment, attendance, a camp arrival or a podium result. SQLSTATE 23503, HINT `child_has_history`; the current app already shows „Nu am putut șterge copilul.”. A child without history is deleted as before. Account deletion keeps its behaviour. Removing the parent directly from auth.users is refused when a child has collected money. Verify with `pwsh -File supabase/tests/child-delete-history/run.ps1`.

00221_profile_protected_fields.sql was applied as `20261219085445` on 2026-12-19, before 00203. The production schema is now 00192 + 00221 + 00218; tests against production start from there. A signed-in account could write any column of its profile through the API, including `deleted_at`, `email` and the creation date, and an account without a profile row could insert one with any role. `authenticated` now keeps only `UPDATE (name, phone)`, the two fields the app, the admin form and the MCP server write; `anon` keeps no write. Inserts come from `handle_new_user()`, everything else from Edge Functions or definer functions. A disabled or deleted account can no longer change its row during the remaining lifetime of its token. Verify with `pwsh -File supabase/tests/profile-protected-fields/run.ps1`.

00223_notification_lock_order.sql (pending). After 00196, in the same transaction as 00194 to 00198 (`supabase/releases/notification-history/package.sql`). A payment holds its enrollment and waited for the payer profile, while account deletion takes them in the opposite order, so the database stopped one of them. `private.allow_history_insert()` now skips only the notification when the profile is locked. Verify with `pwsh -File supabase/tests/notification-history-release/run.ps1`.

00226_settle_refund_lock_order.sql (pending). Needs only 00119. Apply it before 00194–00198, or after they are applied together with 00223, and no later than 00213. `settle_payment_refund` locks the payment before the refund and, when the refund also cancels the enrollment, the enrollment before both, the same order as account deletion. Before this, confirming a card refund that also cancels the enrollment could deadlock with the deletion of the adult's account after 00213; the refund stayed `pending` until Stripe sent the webhook again. The result of the function does not change. Verify with `pwsh -File supabase/tests/account-deletion-competition/run.ps1`.

00228_account_deletion_reasons.sql (pending). Apply after 00203, which cannot be applied once this one is in place, after 00226, and after 00223 wherever 00194 is installed; before or after 00213, 00215, 00217, 00219 and 00220. It must be live before the privacy policy from #620. `delete_my_account()` compares the reasons of `payment_refunds` and, with 00215, `camp_cancellations` with the names of the account and of all its children, before the names are cleared. If a reason contains any name part with at least 3 letters as a whole word (case and diacritics ignored), the whole reason becomes `Motiv șters odată cu contul.`; amounts, dates and states stay. Name parts of 1-2 letters, nicknames, inflected forms, typos, reasons written after the deletion and names of children deleted before the account are not detected. `begin_payment_refund` and `record_stripe_refund` now lock the enrollments first, so a refund and the deletion wait for each other instead of deadlocking. Accounts deleted before this migration are not changed. Verify with `pwsh -File supabase/tests/account-deletion-reasons/run.ps1`.

00229_account_deletion_attendance.sql (pending). Apply after 00203, which cannot be applied once this one is in place, and after 00223 wherever 00194 is installed; apply it before 00228 or in the same window. `delete_my_account()` locks the children before their enrollments, the same order as marking attendance. Before this, marking attendance or an entrance check-in during the account deletion could deadlock. Attendance that starts first is kept without the name; attendance that starts second is refused. It covers only course attendance and the entrance check-in; activity attendance and health consent need 00230. Verify with `pwsh -File supabase/tests/account-deletion-attendance/run.ps1`.

00230_account_deletion_writes.sql (pending). Apply after 00203 and 00229; it stops if either is missing. An enrollment sent during the account deletion could stay active on the deleted account; `save_enrollment_batch()` now refuses a deleted account. `record_activity_attendance()` locks the children in order and `set_child_health_consent()` locks the parent first, so neither deadlocks with the deletion. Verify with `pwsh -File supabase/tests/account-deletion-writes/run.ps1`.

00219_deleted_account_card_payments.sql (pending). Apply after 00203, whose check expects the previous `delete_my_account`, and after 00213, which the migration requires because a kept competition registration loses its birth date; independent of 00209, 00210, 00212 and 00214 to 00218. Deleting an account used to erase a started card payment, so money collected later by Stripe had no record. The payment now stays, linked to the anonymized account, with `release_requested_at` set. `private.request_payment_release()` calls the Edge Function `release-deleted-payments` after the deletion and every five minutes while something is open; it expires the Checkout Session or cancels the PaymentIntent, then marks the payment FAILED through `finish_payment_release`, which saves the date in `release_confirmed_at`. If Stripe already collected the money, or the webhook arrives later, `apply_enrollment_payment_result` records it as SUCCEEDED on the cancelled enrollment, grants nothing and sets `refund_required_at`. The same applies to any other cancelled enrollment paid by card. The receipt email is removed from the saved Stripe request. Deploy `release-deleted-payments` with `verify_jwt = true` before applying the migration; it reads `service_role_key` from Vault like the other scheduled calls. `stripe-webhook` does not change. To roll back, unschedule `release-deleted-payments`. Verify with `pwsh -File supabase/tests/account-deletion-card/run.ps1`.

00231_acceptance_erasure.sql (pending). Apply after 00203, 00215 and 00219; it stops if any is missing. Adds the private register `private.data_requests` (no name, email or free text, no API access) and two owner-only functions that decide and erase one `checkout_acceptances` row at a time, on request. The append-only trigger lets a row go only when the register marks it erased in the same transaction. Nothing runs on its own. The 3-year term, chosen on 2026-12-21 subject to a lawyer's opinion that is still missing, is kept only in `private.acceptance_retention()`; do not apply the migration before that is settled. The term starts at the latest of the offer end, payment, refund and participation, never at `updated_at`. Steps in `supabase/releases/acceptance-erasure/README.md` and `supabase/releases/notification-objection/README.md`. Verify with `pwsh -File supabase/tests/acceptance-erasure/run.ps1`.

**Next migration number = highest existing + 1.** Check with
`git ls-files supabase/migrations | tail -1` before creating one — do not trust a
number written down elsewhere.

### To-Do #149 database rollout

`00048_enrollment_price_snapshots.sql` is the isolated-tested EUR/RON pricing
foundation for the first slice of plan #102. The owner subsequently authorized
the complete To-Do. It was applied remotely as `20260911121324` on 2026-09-11.
It adds organizer exchange rates and immutable accepted RON payment snapshots.
Offer constraints are `NOT VALID` to preserve legacy rows with unknown currencies
or missing EUR rates; new/updated rows must comply. Audit and reconcile historical
offers before validating those constraints. The deployment inventory contained
7 RON courses, 2 RON activities and 4 RON camps, with no existing EUR offers.

`00049_atomic_camp_offer_pricing.sql` was tested against the existing camp pricing
functions in isolated PostgreSQL and applied as `20260911122634` on 2026-09-11.
It saves currency, exchange rate, base price, breakdown and age prices in one
owner-authorized transaction. Failed saves preserve the entire previous offer.
Live verification confirmed SECURITY INVOKER, authenticated execution and no
anonymous execution; the four existing camp offers remained in RON.

On 2026-09-11, the isolated SQL suites and backend review passed before applying:

| Local migration | Remote version |
| --- | --- |
| 00050_atomic_enrollment_payment_completion.sql | 20260911130522 |
| 00051_safe_legacy_draft_cancellation.sql | 20260911130525 |
| 00052_atomic_camp_enrollment_quote.sql | 20260911130528 |
| 00053_frozen_stripe_intent_requests.sql | 20260911130531 |
| 00054_atomic_camp_form_save.sql | 20260911131631 |

Live verification confirmed all four RPCs are SECURITY INVOKER, executable by
service_role and inaccessible to authenticated callers. The frozen Stripe request
table has RLS and no client access. An unbound request older than 23 hours requires
reconciliation rather than risking a second intent after Stripe idempotency expiry.
Generated application database types include these migrations.

Migration 00054 saves camp metadata and the complete offer in one transaction,
including initial creation. The form supplies a stable UUID so an uncertain response
can be retried without creating another camp. Isolated tests cover failed initial
save without an orphan, full update rollback and ownership. Independent review
passed. Live checks confirm SECURITY INVOKER, authenticated access and no anonymous
access; an audit-club save stored EUR 123.45, rate 5.123456 and a EUR 99.99 age tariff.

Do not deploy the enrollment handlers independently: course/activity quote versions,
frontend confirmation, displays and snapshot-based course fulfillment still require
the coordinated follow-up described in
`docs/superpowers/specs/2026-09-11-todo-149-eur-ron-contract.md`.

Feature #280: `00055_camp_announcement_audience.sql` was applied as
`20260914154559` (`camp_announcement_audience`) on 2026-09-14. Live readback
confirmed CAMP in both `audience_club_id` and the audience-kind constraint.
The existing ownership and enrollment policies remain unchanged. The prior
review exercised 22 isolated SQL checks for ownership, parent eligibility and
media visibility; this does not substitute for the parent-feed verification.

Feature #280: `00056_parent_announcement_feed.sql` was applied as
`20260914160121` (`parent_announcement_feed`) on 2026-09-14, after 67 isolated
SQL assertions and independent review. All three client RPCs are SECURITY
INVOKER, executable by authenticated users and inaccessible to anonymous users.
Live parent impersonation returned an empty feed and the audit parent's enrolled
course. Author insertion is tied to the authenticated user; existing authors and
announcement identities are immutable. Generated client types reflect this schema.

Feature #326: `00057_android_parent_push.sql` was applied as
`20260915092254` (`android_parent_push`) on 2026-09-15, after 80 isolated SQL
assertions, concurrent claim tests and review. The four parent RPCs derive the
caller identity; the three delivery RPCs are executable only by service_role.
All six new tables have RLS. Private queue tables intentionally have no client
policies. The authenticated SECURITY DEFINER advisor notices describe the four
explicitly guarded parent entry points, not anonymous access.

The `dispatch-push` Edge Function uses its own backend secret with JWT gateway
verification disabled. The `dispatch-parent-push` cron invokes it every minute
using Vault. A live empty dispatch returned HTTP 200 after FCM authorization;
this does not establish device delivery. Generated public types include the schema.

To-Do #154: `00058_camp_requirements.sql` was applied as
`20260915115819` (`camp_requirements`) on 2026-09-15 after the owner authorized
the migration. It adds a JSON list to camps and includes it in the existing
owner-authorized atomic camp save RPC. Anonymous execution remains revoked;
authenticated execution retains the existing ownership check. Generated
application types match the applied schema.

To-Do #154 follow-up: `00059_camp_requirement_categories.sql` was applied as
`20260915122255` (`camp_requirement_categories`) on 2026-09-15 after the owner
replaced the flat list with categories and numbered items. It converts every
existing text item to quantity one in a legacy category, then enforces the
new JSON shape. The existing camp-owner authorization and atomic save RPC
remain unchanged.

Feature #327: `00060_atomic_enrollment_creation.sql` was applied as
`20260915142234` (`atomic_enrollment_creation`) on 2026-09-15. The service-only
batch RPC saves enrollment/payment pairs atomically, serializes requests for an
offer and preserves frozen prices and compatible paid retries. Isolated SQL tests
cover rollback, ownership, concurrent retries, final-seat capacity and concurrent
payment completion. Product types were regenerated from the applied schema.
`create-enrollment` v8 and `create-payment-intent` v8 were deployed with JWT
verification retained. The intent follow-up restricts new intents to card (including
Google Pay) and safely normalizes eligible existing TEST intents without replacing
their IDs or changing amounts. Android device evidence is recorded separately.

To-Do #151: `00061_free_enrollment_fulfillment.sql` was applied as
`20260916144814` (`free_enrollment_fulfillment`) on 2026-09-16 after the owner
authorized landing the stack. It keeps the service-only batch RPC and fulfills
a confirmed 0 RON quote immediately: enrollment ACTIVE, payment SUCCEEDED
without a Stripe intent. A mixed batch still requires a card intent only for
children with amount > 0. Isolated SQL and enrollment contract tests cover the
free and mixed paths. `create-enrollment` was deployed as version 9 with JWT
verification retained; amount 0 is treated as already fulfilled.

To-Do #155: `00062_camp_rules.sql` was applied as `20260916145126` (`camp_rules`)
on 2026-09-16. It adds nullable `camps.rules` (max 8000 characters) and persists
it through `save_camp_offer` when the metadata JSON includes the `rules` key.

Client presentations: `00063_demo_source_receipts.sql` was applied as
`20260917130713` (`demo_source_receipts`) on 2026-09-17. It adds an empty
private ownership ledger for presentation preparation/reset, with RLS enabled.
Anonymous, authenticated and agent_sql access are revoked; service_role
receives only SELECT, INSERT and UPDATE. No product rows were created or
changed.

To-Do #159: `00064_camp_age_price_components.sql` was applied as
`20260917133554` (`camp_age_price_components`) on 2026-09-17 after isolated
SQL tests and owner authorization (choice A). The ledger prefix is 00064 so
it does not collide with `00063_demo_source_receipts.sql`. The remote version
and function body were not re-applied. It stores named cost components on
`camp_age_prices.components`. Existing age rows were backfilled as one
`Participare` component equal to the stored amount. Ten live age-price rows
matched the sum check after apply. `save_camp_offer` still writes `by_age`
offers atomically; component names are kept with the totals. Templates are
not part of this migration.

To-Do #159 (owner choice C, 2026-09-21): Edge Function `bnr-rate` reads the
official BNR daily XML `https://curs.bnr.ro/nbrfxrates.xml` (BNR moved the
file off `www.bnr.ro` on 2026-08-06; same `nbrfxrates.xml` EUR row), returns
`{ date, eur_ron_millionths }`, caches the day's rate in memory plus
`Cache-Control`, and is called by the camp form with JWT verification.
No table. EUR camp save freezes that rate on the offer; existing enrollments
are not recalculated. Deployed as version 1 with JWT verification on
2026-09-21; source matches this branch.

To-Do #160: `00065_camp_rules_file.sql` was applied as `20260921130941`
(`camp_rules_file`) on 2026-09-21 after isolated SQL tests and owner
authorization for this slice. It adds one optional rules file per camp (PDF,
images, Word, Excel, 10 MB) on `camps` plus public bucket `camp-rules`.
`save_camp_offer` does not write the file columns. Listing stays closed; public
pages download through the public URL, like `camp-photos`.

To-Do #160, same file on courses and activities: `00066_course_activity_rules_file.sql`
was applied as `20260922071648` (`course_activity_rules_file`) on 2026-09-22
after the isolated SQL test on PostgreSQL 16. It adds the same optional file
columns to `courses` and `activities`, public buckets `course-rules` and
`activity-rules`, and path-scoped organizer policies. A club may update an
activity it owns, and only those four columns. `00065` was not re-applied.
Listing stays closed.

To-Do #160, club activity form: `00067_club_activity_management.sql` was applied
as `20260922074443` (`club_activity_management`) on 2026-09-22 after the
isolated SQL test on PostgreSQL 16. It drops the column guard and lets a club
insert and update its activities the same way it can for courses, assigning a
roster coach. Coaches and admins keep their access. `00065` and `00066` were
not re-applied.

To-Do #152: git file `00068_camp_adult_enrollment.sql` is the complete isolated
migration (adult tariff table, XOR enrollments, snapshot/batch/offer save).
It was applied remotely on 2026-09-22 in slices because of MCP payload limits,
then a copy error in the snapshot guard was corrected to match the git file.
`00065`–`00067` were not re-applied.

| File | Remote `version` | Remote `name` |
|------|------------------|---------------|
| `00068_camp_adult_enrollment.sql` (table, RLS, XOR, policies) | `20260922112747` | `camp_adult_enrollment` |
| same file (snapshot validator, adult offer RPC) | `20260922112848` | `camp_adult_enrollment_snapshot` |
| same file (guard adult match; `IS NOT DISTINCT FROM`) | `20260922112900` | `camp_adult_enrollment_guard_fix` |
| same file (`apply_enrollment_payment_result`) | `20260922112918` | `camp_adult_enrollment_payment_result` |
| same file (`save_enrollment_batch`) | `20260922113006` | `camp_adult_enrollment_batch` |
| same file (`salveaza_pretul_adult`, `save_camp_offer`) | `20260922113039` | `camp_adult_enrollment_offer_save` |

Edge Functions after that apply: `validate-enrollment` ACTIVE v8 JWT and
`create-enrollment` ACTIVE v10 JWT.

To-Do #153 skeleton: `00069_competitions.sql` was applied as remote version
`20260922171407` (`competitions_skeleton`) on 2026-09-22. It adds
`public.competitions`, `pot_administra_concurs`, and the public bucket
`competition-photos` (owner select/insert/delete, no public listing). A
rollback probe on a subset of the constraints ran first and left no rows.
`00065`–`00068` were not re-applied. The table was empty after apply.

To-Do #159 stage 2: git file `00070_camp_templates.sql` was applied once on
2026-09-22 as `20260922172538` (`camp_templates`). It was not re-applied.
`00065`–`00069` were not re-applied.

To-Do #153 completion: git file `00071_competition_offers_and_coaches.sql` was
applied once on 2026-09-23 as `20260923093854`
(`competition_offers_and_coaches`). The remote now has the schedule fields,
routes, age categories, associated coaches, and public GPX bucket.
`00072_competition_registrations.sql` was applied on 2026-09-23 as
`20260923100151` (`competition_registrations`). It adds child and adult
registrations, server-side eligibility and offer snapshots, and payment access.
`00073_competition_podium.sql` was applied on 2026-09-23 as `20260923100211`
(`competition_podium`). It adds editable results and publication by category.

To-Do #153 route gallery: `00074_competition_route_photos.sql` was applied on
2026-09-23 as `20260923100241` (`competition_route_photos`). It adds up to 12
ordered JPEG, PNG or WebP photos per route in the public `competition-photos`
bucket, with organizer writes and a route-scoped storage path.

To-Do #153 large GPX support: `00075_competition_route_gpx_limit.sql` was applied
on 2026-09-23 as `20260923131404` (`competition_route_gpx_limit`). The public
`competition-routes` bucket now accepts GPX files up to 12 MiB, including the
10,183,045-byte Via Maior source file supplied for the demonstration contest.

After these migrations, the competition registration Edge Functions were
deployed as `validate-competition-registration` v1 and
`create-competition-registration` v1. The shared adult payment contract was
deployed in `create-payment-intent` v9, `mark-cash-paid` v6, and
`stripe-webhook` v6. All five are ACTIVE as of 2026-09-23.

Section #629 public activity cards: `00076_activity_spots_remaining.sql` was
applied once on 2026-09-24 as `20260924141924` (`activity_spots_remaining`).
It returns capacity minus PENDING and ACTIVE activity enrollments. NULL
capacity stays unlimited. Anon and authenticated may execute it; they still
cannot read `enrollments`.

Hero photos, 2026-09-28: `00077_club_activity_hero_photo.sql` was applied
once as remote `20260928094434` (`club_activity_hero_photo`). A club can
write the public `activity-photos` bucket, the same way a coach already can.

Activity ages, 2026-09-29: `00078_activity_age_range.sql` was applied once
as remote `20260929125751` (`activity_age_range`). `activities.age_from` and
`activities.age_to` are nullable integers with no default and no check, the
same shape as `courses`. Existing activity rows stay null on both columns.

Google coach invitations, 2026-10-01: `00079_atomic_coach_invitation.sql` was
applied once as remote `20261001100205` (`atomic_coach_invitation`). The
service-only transaction promotes a verified PARENT identity, creates the coach
profile and sport associations, and consumes the invitation atomically. Its
private identity helper exposes only a boolean and grants no table access to
`auth.users`. The authenticated Edge Function `redeem-coach-invitation` was
deployed ACTIVE v1 with JWT verification; `register-coach` was updated to ACTIVE
v7 and retains its anonymous entry point and optional Stripe setup.

Admin dashboard stats, verified remotely 2026-10-07: `00080_admin_stats.sql`
is already applied as version `20261002115542`, name `admin_stats`; it was not
applied again during this verification. `created_at` is outside the 00036 GRANT
on `profiles`, and PostgREST
cannot compare `current_uses < max_uses` column-to-column, so exact 7-day user
and active-unexpired invite counts need this SECURITY DEFINER `admin_stats()`
RPC (`get_my_role() = 'ADMIN'`). The client tries the RPC and falls back to
`count: exact` / `admin_users()` / invite-code rows when unavailable, capped
at `max_rows=1000` (`supabase/config.toml`). A capped fallback shows a `+`
suffix.

Admin coach count bug #1095, applied 2026-10-14 after owner approval as remote
`20261014075237` (`admin_stats_coach_role`):
`00088_admin_stats_coach_role.sql` replaces `admin_stats()` so `coaches` counts
`profiles.role = 'COACH'`, the same set `/admin/users?role=COACH` lists. Before it
the RPC counted `coach_profiles`, which also holds the admin account's coach profile
(live 2026-10-14: 16 coach profiles, 15 COACH users). The live body matched 00080
(md5 `b5db31b8916396d86f1b119e2a2ce018`) before the replacement; only the `coaches`
line changes. The client fallback counts the same set. After applying, the admin
dashboard shows 15 coaches, matching the COACH list.

Admin sports #457, applied and verified 2026-10-07: `00081_restrict_sport_deletion.sql`
replaces cascading sport references in `coach_sports` and `club_sports` with
`ON DELETE RESTRICT`. Existing course and activity references already block deletion.
Remote version is `20261007101003`, name `restrict_sport_deletion`. Isolated SQL
and concurrent-association tests passed. Live readback confirms RESTRICT on both
associations; disposable coach-only and club-only fixtures each rejected deletion
with the corresponding foreign-key constraint, retaining the sport.

The merged `create-managed-coach` source was deployed ACTIVE v7 on 2026-10-07.
All five deployed files match the source at `24d483b6c1acd7f56fc357c347c12fa6426a88d9`.
Its existing `verify_jwt=false` configuration remains because the handler authenticates
the bearer token and requires an enabled ADMIN or CLUB profile itself. Fifteen Deno
contract tests and the entrypoint type check passed. A consented disposable account
was created through the ADMIN UI and verified as confirmed, enabled COACH with a
coach profile; login reached `/coach`. No human UI acceptance or shipping gate was set.

Club location form feature #418, applied and verified 2026-10-07:
`00082_location_county.sql` adds nullable `public.locations.county` without changing
existing rows or RLS. Remote version is `20261007115343`, name `location_county`.
Database types were regenerated from the remote schema, including the previously
applied `admin_stats` RPC. The description column remains; club form writes omit it.

To confirm git and the remote still agree:

```bash
npx supabase link --project-ref ehdzafadshbaaghzdzdo
npx supabase migration list
```
- `00083_expand_location_types.sql` — applied as remote `20261007132208` (`expand_location_types`) on 2026-10-07 for feature #418. The location type CHECK now accepts 24 grouped options, retaining POOL/TRACK/GYM/OTHER. A rollback-only live assertion accepted all 24, rejected an unknown type through locations_type_check and left zero temporary rows. Types were regenerated and compared unchanged; RLS, columns and existing data are unchanged.

- `00084_location_reverse_cache.sql` — applied as `20261008080147` (`location_reverse_cache`) on 2026-10-08 for bug #1143. Adds two service-only RLS tables and invoker RPCs for seven-day reverse-geocoding cache and a global Nominatim lease/cooldown. Anonymous and authenticated table/RPC grants are revoked; service-role access and RLS were verified remotely. Local isolated SQL and concurrent-claim tests passed. Application types were regenerated. These are disposable provider/cache records; no location or profile records are changed.
- `00085_location_reverse_provider.sql` — applied as `20261008083235` (`location_reverse_provider`) on 2026-10-08 for bug #1143. Renames the lease singleton to provider-neutral `fallback` and updates the invoker RPCs, retaining RLS, grants, cache and cooldown. The evaluated Nominatim service rejected Supabase requests (HTTP 403); `location-reverse` v4 uses the independent public Photon endpoint at `photon.koalasec.org`. Deno contracts, entrypoint checking, isolated SQL and concurrent claims passed. Chrome with `photon.komoot.io/reverse` blocked returned HTTP 200 and autofilled Timișoara / Timiș / Intrarea Ormos Zsigmond through the deployed fallback in 2.2 seconds. Public application release is recorded separately.
- `00086_club_location.sql` — applied as `20261009120134` (`club_location`) on 2026-10-09 for UI sections #773 and #650, at the owner's request in the guided spec session. Adds nullable `public.clubs.county`, `lat` and `lng` with `clubs_point_check` (both coordinates or neither, within range) and grants SELECT on the three columns to anon and authenticated, matching the column grants from 00012/00035. `my_club()` returns them unchanged. Remote check: the 15 existing clubs are untouched (0 rows with a point), grants listed for both roles, and a rollback-only assertion rejected a half point and accepted a full one. Types were regenerated; only these columns changed.
- `00087_club_invitation_redemption.sql` — applied as `20261013203548` (`club_invitation_redemption`) on 2026-10-13 for bug #1146, at the owner's request ("aplică migrarea 00087 și deploy register-coach pentru #1146"). Replaces `redeem_coach_invitation` so a code that is not an admin code falls back to `club_invitation_codes`: the parent is promoted to COACH and linked in `club_coaches` in one transaction, with expiry and max uses checked under a row lock; an existing coach redeeming a club code joins that club, and a repeat by a member consumes nothing. Adds `join_club_by_invitation(text)` (SECURITY DEFINER, `auth.uid()`, coaches only, EXECUTE for authenticated only) and the service-only `private.claim_club_invitation`. Remote check: anon cannot execute the join RPC, clients cannot execute the private helper or `redeem_coach_invitation`. `register-coach` v8 deployed the same day with a preflight that accepts club codes; an unknown code still returns `INVALID_INVITATION` live. End to end with the test accounts: the CLUB account generated a one-use code, the COACH account joined "UI Audit Club TM" from its profile (code now 1/1), and a repeat reported "already a member". Types were regenerated and compared identical.
- `00089_club_assets_owner_policies.sql` — applied as `20261014075856` (`club_assets_owner_policies`) on 2026-10-14 for bug #1147, at the owner's request ("aplică migrarea 00089 club-assets pe producție pentru #1147"). Replaces the role-only `club_assets_owner_insert/update/delete` storage policies with ones bound to `my_club_ids()` on the first path segment (ADMIN keeps access) and adds `club_assets_owner_select`, so a club can delete its replaced logo or cover. Remote check: four policies, all `{authenticated}`. Live with the test accounts: the CLUB account uploaded, listed and deleted a probe file in its own folder; its upload into another club's folder and the COACH account's upload into the club folder were both refused by RLS; zero probe files remain. The bucket stays public, so display is unchanged. Isolated SQL test `supabase/tests/run-club-assets-storage.ps1`.
- `00090_course_activity_photos_owner_policies.sql` — applied as `20261014083255` (`course_activity_photos_owner_policies`) on 2026-10-14 for bug #1184, at the owner's request (decision card 08:16 and the owner's message in the project chat), through the Supabase CLI on the owner's PC. Replaces the role-only `course_photos_coach_insert/update/delete` and `activity_photos_insert/delete` storage policies with ones bound to `pot_administra_curs()` / `pot_administra_activitate()` on the first path segment (owning club, the offer's coach, or ADMIN) and adds owner SELECT policies, so a replaced hero photo can be deleted. Remote check: seven policies, all `{authenticated}`. Live with the test accounts: CLUB and COACH uploads into another coach's course and activity folders were refused by RLS and listed 0 files; read-only impersonation of the real owning coaches showed each sees its own photos and none of anyone else's. Public photo URLs still return 200. The buckets stay public, so display is unchanged. 19 orphaned activity photos under deleted activities (2026-09-29) remain, deletable only by ADMIN. Isolated SQL test `supabase/tests/run-course-activity-photos-storage.ps1`.
- `00091_club_public_email.sql` — applied as `20261014094601` (`club_public_email`) on 2026-10-14 for bug #1186, at the owner's request (decision card "Aplică tot", 08:48). Adds the generated column `public.clubs.public_email` (the email only when `public_email_consent`, otherwise NULL) and grants SELECT on it to anon and authenticated. Remote check: anon `GET /rest/v1/clubs?select=public_email` returned 200 with 15 rows, all NULL (no club has consented yet). The public club page (PR #162, merge `3e08c18`) reads only this column.
- `00092_revoke_anon_club_email.sql` — applied as `20261014094910` (`revoke_anon_club_email`) on 2026-10-14 for bug #1186, after the PR #162 frontend was live on motiontimisoara.com. Revokes anon SELECT on `public.clubs.email` and EXECUTE on `public.cheama_purge_expired_media()` from PUBLIC, anon and authenticated (the cron job runs it as postgres). Remote check: anon `select=email` now returns 401 `42501 permission denied`, `select=public_email` still 200, `/cluburi/<id>` still loads; authenticated keeps SELECT on `email` for the admin club list; neither anon nor authenticated can execute the purge function.
- `00093_admin_clubs.sql` — applied as `20261014110938` (`admin_clubs`) on 2026-10-14 for bug #1188, at the owner's request (decision card "Aprob toate 3", 11:08). Adds `public.admin_clubs()` (SECURITY DEFINER, raises 42501 unless `get_my_role()` is ADMIN; EXECUTE for authenticated only) returning id, name, city and email for the admin club list. Remote check with the test accounts: ADMIN gets 15 rows; PARENT, COACH and CLUB get 42501; anon cannot execute it. No existing read changed.
- `00094_revoke_authenticated_club_email.sql` — applied as `20261014120421` (`revoke_authenticated_club_email`) on 2026-10-14 for bug #1188, at the owner's request (same decision card as 00093), after the PR #167 frontend (merge `a426cf9`) was live on motiontimisoara.com. Revokes SELECT on `public.clubs.email` from authenticated. Remote check with the test accounts: `select=email` now returns 42501 for PARENT, COACH, CLUB and ADMIN (it already did for anon); `public_email` still returns 15 rows for everyone; the CLUB owner still sees its own email through `my_club()`; ADMIN reads the list through `admin_clubs()`. Live in Chrome at 1440 and 375: `/admin/clubs`, `/admin/codes`, `/club/profile` and `/cluburi` load with no console errors and no failed REST calls.
- `00095_child_safety_fields.sql` — applied as `20261019104214` (`child_safety_fields`) on 2026-10-19 for feature #486, at the owner's request (decision card "Aplică migrarea 00095", 10:36:53), from the owner's PC after the cloud classifier refused the apply. Adds nullable `public.children.photo_consent` (boolean; NULL means the parent has not answered yet), `pickup_persons` (text, `children_pickup_persons_length` ≤ 500) and `swim_level` (`children_swim_level_check`: `no`, `basic`, `yes`). RLS and the table-level grants are unchanged and cover the new columns. Remote check: three nullable columns and both checks present; all 17 existing children have NULL in the three columns; a probe on a temporary copy of the table accepted a valid row and rejected `swim_level = 'maybe'` and a 501-character `pickup_persons`, leaving no rows. Types were regenerated from the remote schema (this also picked up the existing `public_email` column in a function return type).
- `00096_child_health_diet.sql` — applied as `20261019105442` (`child_health_diet`) on 2026-10-19 for feature #486, after the owner approved it on a decision card (the request "Sănătate + mâncare, plecare separat", 10:46:19, then the migration card), from the owner's PC. Adds nullable `public.children.medical_notes` (text, `children_medical_notes_length` ≤ 1000) and `dietary_restrictions` (text, `children_dietary_restrictions_length` ≤ 500). RLS and the table-level grants are unchanged and cover the new columns. Remote check: two nullable text columns and both checks present; no existing child has a value; a probe on a temporary copy accepted 1000 and 500 characters and rejected 1001 and 501, leaving no rows. Regenerated types match `src/lib/database.types.ts` exactly.
- `00097_club_announcements_course_coach_read.sql` — applied as `20261020083607` (`club_announcements_course_coach_read`) on 2026-10-20 for feature #284 slice 1, after the owner approved it on a decision card ("Aplică migrarea 00097", 08:31:40), from the owner's PC after the cloud refused the apply. Replaces `club_announcements_select` with the 00021 condition plus the coach of the targeted course, for published announcements only and only when the course belongs to the announcing club; attachment and `announcement-media` storage reads follow the announcement. Remote check: one policy with the coach clause. Read-only impersonation on course announcement `92e3dc02`: the course coach now reads the announcement, its attachment row and its stored video (1/1/1, was 0/0/0), while the same coach reads 0 for the club-wide announcement `3a8e6603`; a parent with no child in the club and another club's owner still read 0; the owning club and ADMIN read 1. Isolated SQL test `supabase/tests/club-announcement-coach-read.sql` in the announcement suite. Types are unchanged (policy only).
- `00098_shared_location_guard.sql` — applied as `20261020093952` (`shared_location_guard`) on 2026-10-20, after the owner approved it on a decision card ("Aplică migrarea 00098", 09:37:02), from the owner's PC after the cloud refused the apply. Adds the `BEFORE UPDATE OR DELETE` trigger `locations_shared_guard` on `public.locations` with `SECURITY DEFINER` function `guard_shared_location()` (no EXECUTE for anon/authenticated). A non-admin caller can no longer deactivate, delete, or change `address`/`city`/`county`/`lat`/`lng` of a location that a course, activity, camp or competition of another organizer references. ADMIN and calls without a user are unaffected. The error carries HINT `shared_location_guard`, which the club/coach location pages show. Remote check: function source md5 matches the file; trigger enabled. A rolled-back probe as the owner of Club Audit Motion deactivating "Bazin Audit Motion" was blocked naming "Antrenor Spec 504, Demo Coach"; the row stayed active. Isolated SQL test `supabase/tests/shared-location-guard.sql` (CI job `location-guard-sql`). Types are unchanged (trigger only).
- `00099_parent_camp_participation_read.sql` — applied as `20261021092753` (`parent_camp_participation_read`) on 2026-10-21 for feature #493 slice 1, after the owner approved it on a decision card ("A + aplică migrarea 00099", 09:26:40), from a cloud thread through the Supabase MCP. Adds `public.get_my_children_camp_attendance()` (SECURITY DEFINER, STABLE, `search_path = ''`; EXECUTE for authenticated only) returning the camp arrival/departure rows of the caller's own children with the camp title and period. `camp_participation` keeps its 00045 service-only grants. Remote check: function source md5 `c94715d9ed8e04dbe55c62f63a8f95c9`; anon cannot execute it; neither anon nor authenticated can select the table. A rolled-back probe inserted one arrival for a real camp enrollment: the child's parent read 1 row, another parent 0, and a direct table read as authenticated was denied; the table still has 0 rows. Regenerated types match `src/lib/database.types.ts`.
- `00100_activity_attendance.sql` — applied as `20261021105120` (`activity_attendance`) on 2026-10-21 for feature #520 slice 1, after the owner approved it on a decision card ("Aplică migrarea 00100", 10:50:37), from a cloud thread through the Supabase MCP. Adds `public.activity_attendance` (one PRESENT/ABSENT row per activity and child, RLS; authenticated may only SELECT rows of their own children or of activities they administer through `pot_administra_activitate`) and `public.record_activity_attendance(uuid, uuid[], text, boolean)` (SECURITY DEFINER, `search_path = ''`; EXECUTE for authenticated only), which accepts the activity's coach, the owning club or ADMIN, only children with an ACTIVE enrollment in that activity, and not before the activity day (Europe/Bucharest). Remote check: function source md5 `c036752334b60dfabae21ae85dc450c4`; anon cannot execute it or read the table; authenticated cannot insert. A rolled-back probe on the real activity enrollment: the activity's coach recorded 1 row and read it, the child's parent read 1 and was refused writing (FORBIDDEN), a direct insert was denied, an unrelated user read 0; the table still has 0 rows. Regenerated types match `src/lib/database.types.ts`.
- `00101_club_approval.sql` — applied as `20261021110736` (`club_approval`) on 2026-10-21 for feature #451. The owner chose variant A ("Construiesc aprobarea: varianta A", 10:58:37) and then approved the apply ("Aplică migrarea 00101", 11:01:26). The cloud MCP apply timed out twice without writing anything, so it was applied from the owner's PC. Adds `public.clubs.approved_at` / `approved_by` and backfills every existing club as approved from `created_at`. Splits `clubs_select`: `clubs_select_anon` covers approved clubs only; authenticated users see approved clubs, their own club, or all clubs as ADMIN. Trigger `clubs_approval_guard` lets only ADMIN, or calls without a user, write the approval. Trigger `guard_pending_club_content` refuses new courses, camps, activities and competitions of a pending club (HINT `club_pending_approval`). Adds `approve_club(uuid)` (ADMIN only, EXECUTE for authenticated) and recreates `admin_clubs()` with `approved_at`. `register-club` is unchanged and creates pending clubs. Remote check: both columns present, 0 of 15 clubs pending, both SELECT policies, five triggers and both functions present. `/cluburi` still lists all 15 clubs. Isolated SQL test `supabase/tests/club-approval.sql` (CI job `club-approval-sql`). Types regenerated, without the separate `activity_attendance` objects from #520.
- `00102_checkout_acceptances.sql` — applied as `20261026095059` (`checkout_acceptances`) on 2026-10-26 for feature #554, after the owner approved it on a decision card ("Aplică 00102 + deploy create-enrollment", 09:50:19), from a cloud thread through the Supabase MCP. Adds the append-only `public.checkout_acceptances` (account, offer, enrollment ids, payment method, terms version + SHA-256, the client's terms version, rules source/file/SHA-256, UTC time; `user_id` `ON DELETE RESTRICT`) and `save_enrollment_batch_with_acceptance()` (SECURITY INVOKER, EXECUTE for service_role only), which runs `save_enrollment_batch()` and inserts the record in one transaction. RLS: the parent reads their own rows and ADMIN all; anon has no grant; only service_role inserts; triggers refuse UPDATE, DELETE and TRUNCATE for every role (HINT `checkout_acceptances_append_only`). Remote check: function source md5 `757b12e9cb494c2a3a9e20be34a3c815`; anon cannot select or execute; authenticated cannot insert, update or execute. A rolled-back probe with one row for the test parent: the parent read 1, another parent 0, ADMIN 1, and the parent's update and insert were refused (42501); the table still has 0 rows. Isolated SQL test `supabase/tests/checkout-acceptances.sql` (CI job `checkout-acceptances-sql`). Types regenerated (only the new table and function were added).
- `00103_coach_photos_owner_select.sql` — applied as `20261027150710` (`coach_photos_owner_select`) on 2026-10-27 for feature #443, after the owner approved it on a decision card ("Aplică 00103 + merge #320", 15:05:49). The Supabase MCP `apply_migration` timed out without writing, so it was applied through the Management API `database/migrations` endpoint from a cloud thread. Adds `coach_photos_owner_select` (`{authenticated}`, SELECT on the caller's own `{user_id}/` folder in `coach-photos`), so Storage can delete a coach's replaced or removed profile photo. ADMIN keeps `coach_photos_admin_all`; the bucket stays public for display. Remote check: policy present with the expected qual. Live with the test coach: replacing the photo now deletes the old object (public URL returns 400), the three orphans from earlier tests were removed by the coach itself, and listing another user's folder returns 0 objects. Types are unchanged (storage policy only).
- `00104_cash_payments_list.sql` — applied as `20261028133827` (`cash_payments_list`) on 2026-10-28 for bug #1283, after the owner approved it on a decision card ("Aplică 00104 + test real", 13:38:16), through the Management API `database/migrations` endpoint from a cloud thread. Adds `public.get_cash_payments()` (SECURITY DEFINER, STABLE, `search_path = ''`; EXECUTE for authenticated only), which lists the cash payments for courses, activities and camps that the caller may confirm with the same rule as `mark-cash-paid`: ADMIN all, COACH by `coach_id`, CLUB by club owner; pending plus confirmed in the last 90 days, cancelled enrollments excluded. No table, policy or grant on an existing object changed. Remote check: function source md5 `dc644f945754056a4b6186b5f96b4744` matches the file; EXECUTE held by authenticated, service_role and postgres only. Live with the test accounts: the parent's cash enrollment at a temporary coach course (750 lei, 10 sessions) was confirmed by the coach from `/coach/payments` and became ACTIVE with 10 sessions; a cash enrollment at a temporary club activity was confirmed by the club; the club saw only its activity, ADMIN saw both. The temporary course, occurrences, activity, enrollments and payments were deleted afterwards; row counts on 60 tables match the baseline except 2 append-only `checkout_acceptances` rows. Isolated SQL test `supabase/tests/cash-payments-list.sql` (CI step in `contracts`). Types were added in the generator's format for the new function only.
- `00105_attendance_after_session_start.sql` — applied as `20261028133751` (`attendance_after_session_start`) on 2026-10-28 for bug #1284, after the owner approved it on a decision card ("Deploy + aplică 00105 + merge #329", 13:37:11), from a cloud thread through the Management API `database/migrations` endpoint. Number 00105 because `00104_cash_payments_list.sql` (#1283) was already on another branch and is applied separately. Replaces only the body of `record_attendance_transaction` from 00042 (live source md5 was checked equal to 00042 before): PRESENT/ABSENT, QR and bulk marks return `TOO_EARLY` until the occurrence's `starts_at`, the moment coach live-location sharing opens; clearing a mark stays allowed and refunds its debit. `record-attendance` v6 was deployed just before with `TOO_EARLY` mapped to 409. Remote check: function source md5 `a553d58a5faca73940d1bdaf6e29ffbd` equals the file; anon and authenticated still cannot execute it; `POST /functions/v1/record-attendance` without a token returns 401. Prod had 0 attendance rows on sessions that had not started, so no data was corrected. Isolated SQL test `supabase/tests/transactional-attendance.sql`. Types are unchanged (function body only).
- `00106_parent_account_deletion.sql` — applied as `20261102103610` (`parent_account_deletion`) on 2026-11-02 for feature #607, after the owner approved it on a decision card ("Aplică 00106 + test real", 10:35:55Z), from a cloud thread through the Management API `database/migrations` endpoint. Adds nullable `public.profiles.deleted_at` and `public.delete_my_account()` (SECURITY DEFINER, `search_path = ''`; EXECUTE for authenticated only), which deletes the caller's account when the caller is a PARENT: it cancels their enrollments, fails pending payments, removes ratings, push devices/preferences, saved locations, announcement views and live-location consents; without paid/refunded payments, checkout acceptances or attendance it deletes the auth user (existing cascades remove profile and children), otherwise it anonymises profile, children, attendance notes and unpaid billing data in place and locks the auth user (anonymised email, no password, identities/sessions/refresh tokens removed, banned 100 years). Other roles get HINT `account_deletion_parent_only`. Remote check: function source md5 `f179b3a1b129ca4c21dc1541e732d6a0` equals the file; anon cannot execute it, authenticated can; no profile has `deleted_at`. Live with two newly created test parents (each with one child), deleted from `/account/profile` on localhost against prod: RPC 200, the user, identity, sessions, profile and child are gone, a new login is refused, and the counts of auth users, profiles, children, enrollments, payments, checkout acceptances, identities and ratings equal the baseline before the test. Isolated SQL test `supabase/tests/parent-account-deletion.sql` (CI step in `contracts`) covers the anonymising branch. Types were added in the generator's format for the new column and function.
- `00107_subscriptions.sql` — applied as `20261102120017` (`subscriptions`) on 2026-11-02 for feature #610, after the owner approved it on a decision card ("Aplică 00107 + merge", 11:58:49Z), from a cloud thread through the Supabase MCP. Spec spec `docs/superpowers/specs/2026-11-02-abonamente-antrenori-cluburi.md`. Adds `public.subscription_plans` (the four plans COACH 10000 / CLUB_START 19900, 3 coaches / CLUB 34900, 10 / CLUB_PRO 59900, unlimited; `stripe_price_id` NULL until #611), the single-row `public.subscription_settings` (`launch_at` NULL, 90 launch-promotion days, 30 signup days), `public.subscriptions` (one row per coach account or club, `ON DELETE CASCADE` from `profiles`/`clubs`, plan FKs tied to the subscriber type), the service-only `public.subscription_events` and the ADMIN-readable `public.subscription_adjustments`. RLS on all five: everyone reads plans and settings, a coach reads their own subscription, a club owner their club's, ADMIN all subscriptions and adjustments; anon and authenticated have no write grant on any of them, writes go through service_role. Adds `public.subscriber_has_access(club_id, coach_user_id)`, `public.offer_has_access(club_id, coach_id)` (the offer's owner pays; no owner is exempt) and `public.coach_has_access(coach_user_id)` (own access or a club with access), all SECURITY DEFINER over `private.subscriber_has_access_at` / `private.coach_has_access_at` (service_role only). While `launch_at` is NULL every check returns true, so nothing is enforced; after launch a subscriber without a row has no access. Isolated SQL test `supabase/tests/subscriptions.sql` (CI step in `contracts`) covers the seven roles, the boundary second of every state, the launch promotion, the NULL switch and the club cover. Remote check: the five tables have RLS, 4 plans (10000/19900/34900/59900, limits -/3/10/-, no price id), 1 settings row with `launch_at` NULL, 0 subscriptions, events and adjustments; the source md5 of all six functions equals the file (`subscriber_has_access` `9b157a5541fa3fb4b8103bfe4b52ecfe`, `offer_has_access` `ae19cce5a73e87aef75fe5bbaf335d3e`, `coach_has_access` `8936943339b55bb07cbd52f11e29786e`); anon and authenticated execute the three public functions but not the private ones. A rolled-back probe: anon reads 4 plans and 1 settings row and is refused on `subscriptions`; authenticated is refused updating plans and inserting events and sees 0 subscriptions; every coach and club has access while `launch_at` is NULL. The subscription blocks of the regenerated remote types match `src/lib/database.types.ts` exactly (the remote also lists the unrelated `revx_*` objects, which are not in this repository).
- `00108_admin_user_detail.sql` — applied as `20261102120912` (`admin_user_detail`) on 2026-11-02 for the owner's request to let the admin edit clubs, coaches and parents, after the owner approved it on a decision card ("Îmi place: merge + aplică 00108", 12:08:56Z), from a cloud thread through the Management API `database/migrations` endpoint. Number checked free on master and all branches right before applying (00107 `subscriptions` was applied at 20261102120017). Adds `public.admin_user_detail(p_user_id uuid)` (SECURITY DEFINER, `search_path = ''`; EXECUTE for authenticated only, raises 42501 for non-ADMIN), returning one profile's id, name, email, role, enabled and phone so `/admin/users/:id/edit` can show and keep the current phone. Writes still go through the existing `profiles_update` policy. The app falls back to `admin_users()` on PGRST202 and then hides the phone field. Remote check: function source md5 `525eede875adbd1353ac784940cd79b7` equals the file; anon cannot execute it, authenticated can; called with the admin test session it returns 1 row with phone, with the parent test session it returns 403/42501. Types were added in the generator's format.
- `00109_admin_clubs_company.sql` — applied as `20261102121539` (`admin_clubs_company`) on 2026-11-02 for feature #625, after the owner approved it on a decision card ("Îmi place: 00109 + merge + deploy", 12:15:20Z), from a cloud thread through the Management API `database/migrations` endpoint. Number 00109 because 00107 (#344) and 00108 were reserved by other open branches. Recreates `public.admin_clubs()` (SECURITY DEFINER, ADMIN only, EXECUTE for authenticated only) so it also returns `phone`, `company_cui`, `company_name`, `company_address` and `company_reg_number`, which authenticated users cannot select directly (00035). No table, policy or grant on another object changed. Remote check: function source md5 `81ebcb879ad1d882c77078254c3e7c03`; anon cannot execute it, authenticated can. With the test ADMIN on localhost against prod, `/admin/clubs` loaded 15 clubs with the new columns and no console errors. Isolated SQL test `supabase/tests/club-approval.sql` covers the new columns. Types were updated in the generator's format for the function's return only.
- `00110_web_push.sql` — applied as `20261102132644` (`web_push`) on 2026-11-02 for feature #629 (parent push on the website), after the owner approved it on a decision card ("Da: producție + merge + test", 13:24:35Z), from a cloud thread through the Management API `database/migrations` endpoint (the Supabase MCP `apply_migration` timed out on a confirmation prompt and wrote nothing, checked before the retry). Live source md5 of `register_push_device` and `prepare_push_delivery` matched 00057 before the change. `push_devices.platform` accepts `web`; `private.web_push_subscription_valid(text)` (no grants) accepts only compact JSON subscriptions for the Google, Mozilla, Apple and Microsoft push hosts; `register_push_device` gains `p_platform text DEFAULT 'android'` (old three-argument signature dropped, EXECUTE for authenticated only); `prepare_push_delivery` also returns `platform` (service_role only). Remote check: source md5 `687404ba64ae75eb96f9472570886231` (validator), `7554a2379f0cb24769aa373bba4c28db` (register), `1584690e4596062db5cad024e1d4b38e` (prepare) equal the file; anon executes none of them. Isolated SQL test `supabase/tests/push-web.sql` runs after the existing push suite. The same release set the Supabase secret `WEB_PUSH_VAPID_JWK` and deployed `dispatch-push` v5.
- `00111_course_photo_captions.sql` — applied as `20261102134856` (`course_photo_captions`) on 2026-11-02 for the course gallery „O zi la curs” (PR #358), after the owner approved it on a decision card („Îmi place: 00111 + test + merge”, 13:48:40Z), from a cloud thread through the Supabase MCP. Number 00111 because 00110 (`web_push`) was claimed by another thread. Adds nullable `public.course_photos.caption` (`course_photos_caption_length` ≤ 60), `consent_confirmed_at` and `uploaded_by` (`ON DELETE SET NULL` to `profiles`), plus the `BEFORE INSERT` trigger `course_photos_require_consent` (function without EXECUTE for PUBLIC/anon/authenticated) that refuses a row without consent (HINT `course_photo_consent_required`) and stamps server time and `auth.uid()`. The single legacy row keeps NULL consent. RLS and table grants are unchanged and cover the new columns. Remote check: function source md5 `9a80e335711a40540b08e09dfd9cd9ef`; anon can select `caption`, authenticated can insert/update the new columns. Live test on localhost against prod with the test COACH on a temporary inactive course: upload was disabled until the consent box was ticked, 6 photos uploaded, 5 captions saved, reorder and delete worked, every row had consent time and `uploaded_by` = the coach, and a direct REST insert without consent returned 400/23514 with the hint. The photos, files and the temporary course were removed afterwards (18 courses, 1 course photo, as before). Types were updated in the generator's format.
- `00112_test_account_visibility.sql` — applied as `20261102151555` (`test_account_visibility`) on 2026-11-02 for bug #1312, after the owner approved it on a decision card ("Da: 00112 + merge", 15:15:36Z), from a cloud thread through the Management API `database/migrations` endpoint. Spec `docs/superpowers/specs/2026-11-02-test-account-visibility.md`. Adds `public.profiles.is_test_account` (no column grant), the trigger `guard_profile_test_account` (refuses changes from anon/authenticated, HINT `test_account_flag_protected`), `private.is_test_owner(uuid, uuid)` (no client EXECUTE) and the PostgREST computed field `public.hidden_from_public(row)` for courses, camps, activities and competitions; the clubs and coach_profiles overloads were replaced by 00113. Remote check: 0 flagged profiles; anon/authenticated cannot select `is_test_account`; anon executes `hidden_from_public` but not `is_test_owner` or the guard; source md5 `14f4d744e4e6d492f4a6561cfe2e7e82` (offer overloads), `e2e54e60c1ee1702f52eb2333589292e` (`is_test_owner`), `0c100485225ca787b0b68369506ba9b6` (guard). An anon REST check found `?hidden_from_public=is.false` returning 200 on courses, camps, activities and competitions and 42501 on clubs and coach_profiles (per-column SELECT grants); 00113 fixes that.
- `00113_test_account_visibility_columns.sql` — applied as `20261102153229` (`test_account_visibility_columns`) on 2026-11-02 for bug #1312, after the owner approved it on a decision card ("Da: 00113 + merge", 15:31:59Z), from a cloud thread through the Management API `database/migrations` endpoint. Number 00113 was checked free right before applying (00114 is reserved by another branch). Replaces the `clubs` and `coach_profiles` overloads of `hidden_from_public(row)` with a real `hidden_from_public boolean NOT NULL DEFAULT false` column (SELECT granted to anon/authenticated). The column is derived from the owner's `profiles.is_test_account` by the BEFORE INSERT/UPDATE triggers `derive_club_hidden_from_public` / `derive_coach_hidden_from_public`, so client writes cannot change it, and kept in sync by the AFTER UPDATE trigger `sync_test_account_visibility` on `profiles`. Remote check: 4 `hidden_from_public` overloads remain (offers); source md5 `1e1e3589f44ac9868f90c23ab3fb06c8` (club), `c114e2549e68d687a3dbfb8a8a284ce4` (coach), `39c8326d6c6a85360f91b02f3c506110` (sync); 0 hidden clubs/coaches. Anon REST with `?hidden_from_public=is.false` returns 200 with full counts on courses 4, camps 9, activities 8, competitions 3, clubs 5 and coaches 10 (nothing flagged yet). Isolated SQL test `supabase/tests/test-account-visibility.sql` (CI step in `contracts`) covers both migrations.
- `00114_camp_activity_photo_galleries.sql` — applied as `20261102153001` (`camp_activity_photo_galleries`) on 2026-11-02 for the camp and activity galleries (feature #637, PR #367), after the owner approved it on a decision card („Îmi place: 00114 + test + merge”, 15:29:41Z), from a cloud thread through the Supabase MCP. Number 00114 because 00112/00113 belong to PR #366. Adds nullable `camp_photos.caption` (`camp_photos_caption_length` ≤ 60), `consent_confirmed_at` and `uploaded_by`; creates `public.activity_photos` (RLS: SELECT for anon/authenticated on visible activities, ALL for `pot_administra_activitate`); and the shared `BEFORE INSERT` function `gallery_photos_require_consent` (no EXECUTE for PUBLIC/anon/authenticated, HINT `gallery_photo_consent_required`) on both tables. The 18 existing camp photos keep NULL consent. Remote check: function source md5 `9bc657bed1be977de02dab77fe3b79c1`, both triggers present; generated types match `database.types.ts` for both tables. Live test on localhost against prod with the test ADMIN: upload disabled until the consent box was ticked, 2 photos with captions on activity „TEST Mini-triatlon de iarnă” and 1 on „Tabără de înot” (caption + reorder), rows stamped with consent time and `uploaded_by`, public mosaics rendered them, and direct REST inserts without consent returned 400/23514 with the hint on both tables. Everything was deleted through the UI afterwards (0 activity photos/files, the camp back to its 6 photos and files).
- `00115_stripe_fee_settlement.sql` — applied as `20261103094543` (`stripe_fee_settlement`) on 2026-11-03 for the exact Stripe fee and the dashboard month card (features #636 and #640, PR #375), after the owner approved it on a decision card („Da, aplică tot”, 09:45:04Z), from a cloud thread through the Supabase MCP. Adds nullable `payments.stripe_fee_amount` (`payments_stripe_fee_amount_check` ≥ 0) and `payments.stripe_destination_account`, the partial index `payments_destination_paid_idx`, and `get_card_payments_month()` (SECURITY DEFINER, COACH and CLUB only, EXECUTE for authenticated only). Remote check: both columns present, the function is SECURITY DEFINER, anon has no EXECUTE; impersonating the test coach returned the current month (`2026-11-01`) with zero payments. Generated types for the two columns and the function match `database.types.ts`. The same approval covered deploying `stripe-webhook` (verify_jwt stays false; an unsigned POST returns 400), `create-payment-intent`, `create-checkout-session` and `stripe-connect`. Isolated SQL test `supabase/tests/run-card-payments-month.ps1`.
- `00116_subscription_access_rules.sql` — applied as `20261104110627` (`subscription_access_rules`) on 2026-11-04 after the owner approved it on a decision card („Da: producție + merge”, 11:04:30Z), from a cloud thread through the Management API `database/migrations` endpoint (the Supabase MCP `apply_migration` raised a confirmation dialog the owner cannot see and was cancelled before it wrote anything; checked before the retry). Feature #614. Rewrites the SELECT policies of courses, activities, camps, competitions, clubs (both) and coach_profiles so visitors and parents read only offers, clubs and coaches with subscription access (`public.offer_listed`, `club_listed`, `coach_listed`, SECURITY DEFINER, EXECUTE for anon/authenticated); COACH, CLUB and ADMIN read as before, and a parent keeps the offers, clubs and coaches of their own enrollments. Adds `public.enrollment_offer_has_access(kind, entity_id)` (service_role only) and the BEFORE INSERT trigger `enforce_enrollment_subscription_access` on enrollments (23514, DETAIL `SUBSCRIPTION_INACTIVE`). With `launch_at` NULL nothing changes. Isolated SQL test `supabase/tests/subscription-access-rules.sql`.
- `00117_club_coach_limit.sql` — applied as `20261104110629` (`club_coach_limit`) with the same approval. Feature #615. BEFORE INSERT trigger `enforce_club_coach_limit` on club_coaches (locks the club row, refuses with 23514 `COACH_LIMIT_REACHED` above the plan limit; the smaller of the current and scheduled plan applies; no plan = no limit) and `public.club_coach_capacity(club_id, plan_code)` (service_role only) for the managed-coach precheck and the club page. Same SQL test.
- `00118_subscription_trials.sql` — applied as `20261104110631` (`subscription_trials`) with the same approval. Feature #616. AFTER triggers create a trialing subscription row for every new coach profile and for a club when it is approved (trial_end NULL before launch, `signup_trial_days` after), and the migration backfills launch-promotion rows (trial_end NULL) for existing coach profiles and approved clubs without one. Same SQL test. Remote check after the three migrations: subscriptions 1 → 15 (9 coach and 5 club launch-promotion rows added, the existing TEST COACH row unchanged), 0 coaches or approved clubs without a row, `launch_at` still NULL; anon reads the same counts as before (courses 4, camps 9, activities 8, competitions 3, clubs 5, coaches 10); anon has no EXECUTE on `enrollment_offer_has_access` or `club_coach_capacity`. Source md5: `offer_listed` `ebd7c49ebd2da8822fb533b36d0966b6`, `enforce_enrollment_subscription_access` `f4a5d22f2bd9167e02aad6f3ad790f60`, `enforce_club_coach_limit` `9d6e0abd6047ae4b2b27b850a020d77f`, `club_coach_capacity` `f6a4e80c22afb3e4c4989507fbf2a290`, `create_coach_subscription_trial` `a759b639481253cb32c6acac750bb78c`, `create_club_subscription_trial` `9d0af3a37bf6b23c83fe6c6e573aff36`. The same approval covered deploying `validate-enrollment` v14, `create-enrollment` v19, `validate-competition-registration` v7, `create-competition-registration` v7, `create-managed-coach` v13, `register-coach` v14 and `redeem-coach-invitation` v7 (verify_jwt unchanged); a live `validate-enrollment` call as the test parent returned 200.
- `00119_admin_payments_refunds.sql` — applied as `20261104114637` (`admin_payments_refunds`) on 2026-11-04 for the admin payment history and refunds (feature #648, PR #382), after the owner approved it on a decision card („Da, aplică și testează”, 11:45:34Z), from a cloud thread through the Management API `database/migrations` endpoint. Adds `payments.amount_refunded` (0 for the 8 existing rows), `card_brand`, `card_last4`; the tables `subscription_invoices` and `payment_refunds` (RLS on, SELECT for ADMIN only, writes only through service-role functions); `private.refresh_refunded_total`, `begin_payment_refund`, `settle_payment_refund`, `record_stripe_refund` (EXECUTE for service_role only) and `get_admin_payments(from, to)` (SECURITY DEFINER, ADMIN only). Remote check: anon has no access to either table, authenticated only SELECT, service_role SELECT/INSERT/UPDATE; authenticated cannot execute `begin_payment_refund`, anon cannot execute `get_admin_payments`; source md5 `begin_payment_refund` `da4fd040580a3a6924415497699c60c8`, `settle_payment_refund` `1a21a67a1cd7e16a52af66b8128e474f`, `record_stripe_refund` `5050c3686ca7033f8417e408d4ea1ad7`, `refresh_refunded_total` `40348ff06f195ce5dc2a4d1aafebeadd`. Generated types for the new tables, columns and function match `database.types.ts`. The same approval covered deploying `admin-refund-payment` v1 (verify_jwt true; no token returns 401), `stripe-webhook` v14 and `stripe-subscription-webhook` v5 (verify_jwt false; an unsigned POST returns 400). Live test in Stripe TEST on the PR preview: a 50 lei card payment stored Visa 4242, a 10 lei partial refund and the 40 lei rest with enrollment cancellation both settled `succeeded` with `re_` ids. Isolated SQL test `supabase/tests/run-admin-payments-refunds.ps1`.- `00120_admin_payments_receiver.sql` — applied as `20261104120349` (`admin_payments_receiver`) on 2026-11-04 after the owner approved it on a decision card („Da, aplică 00120 și curăță”, 12:03:36Z), from a cloud thread through the Management API `database/migrations` endpoint. Feature #648 follow-up found in the live Stripe TEST refund: a card payment without a Connect destination is a platform charge, so `get_admin_payments()` now names Motion România as its receiver and returns `transferred`. The function was dropped and created again (return type change) with the same grants. Remote check: SECURITY DEFINER, authenticated can execute, anon cannot; source md5 `a4913e35d903800c61c551857241cd33`; no data changed.
- `00121_subscription_emails.sql` — applied as `20261105101318` (`subscription_emails`) on 2026-11-05 for feature #623 (PR #384), after the owner approved it on a decision card („Da, mod test + preview”, 10:12:25Z), from a cloud thread through the Management API `database/migrations` endpoint. Function secrets set: `SUBSCRIPTION_EMAILS_MODE=test`, `SUBSCRIPTION_EMAILS_TEST_RECIPIENTS=uiaudit.club@gmail.com`; `RESEND_API_KEY` added by the owner. Adds `subscription_email_log` (one row per subscription email, unique `dedupe_key`, ADMIN read via RLS, service_role writes) and the hourly pg_cron job `subscription-emails` (06:17–18:17 UTC) calling `send-subscription-emails` with the Vault `service_role_key`. Sending is controlled by the function secret `SUBSCRIPTION_EMAILS_MODE` (`off` default, `test` = only `SUBSCRIPTION_EMAILS_TEST_RECIPIENTS`, `live`) and needs `RESEND_API_KEY`.
- `00122_admin_subscriptions.sql` — applied as `20261105101530` (`admin_subscriptions`) on 2026-11-05 after the owner approved it on a decision card („Da, aplică și verifică”, 10:15:04Z), from a cloud thread through the Management API `database/migrations` endpoint. Feature #620 (admin subscriptions panel, PR #385). Adds `private.subscription_access_end`, `get_admin_subscriptions()` (SECURITY DEFINER, ADMIN only) and the service-role-only `begin_subscription_extension` / `apply_subscription_extension`; no table, policy or data change. Remote check: anon cannot execute any of the four; authenticated can execute only `get_admin_subscriptions`; service_role all four; source md5 `get_admin_subscriptions` `409390e69eda06453601a4c95b8b0fb3`, `begin_subscription_extension` `56febca4ed26e24f45b4e334fcf4853c`, `apply_subscription_extension` `eac0509f708a8b4fff0c227e2d0baec6`, `subscription_access_end` `106c15235d8fe573b63f731b65bdd85f`. Generated types match `database.types.ts` (the service-only functions are not exposed). The same approval covered deploying `admin-extend-subscription` v1 (verify_jwt true; no token returns 401). Number 00121 belongs to `subscription_emails` (`20261105101318`). Isolated SQL test `supabase/tests/run-admin-subscriptions.ps1`.
- `00123_subscription_security_fixes.sql` — applied as `20261106095935` (`subscription_security_fixes`) on 2026-11-06 after the owner approved it on a decision card („Da, aplică și verifică”, 09:57:31Z), from a cloud thread through the Management API `database/migrations` endpoint. Bugs #1338, #1339, #1341 and step 1 of #1342 from the subscription security review (To-Do #271): revokes client INSERT/UPDATE on `club_coaches` (DELETE kept) and runs the coach limit trigger on `UPDATE OF club_id, coach_profile_id`; adds the Checkout plan hold (`subscriptions.checkout_plan_code`, `checkout_expires_at`, `hold_club_checkout_plan()` for service_role) that `club_coach_limit()` applies until the session expires; creates COACH trial rows only for COACH accounts and on promotion to COACH, restricts `coach_profiles_insert` to COACH/ADMIN and deletes COACH rows of non-COACH accounts without Stripe ids (1 ADMIN row deleted in production; 15 subscription rows remain); revokes `subscriber_has_access` from anon and `coach_has_access` / `offer_has_access` from anon and authenticated, and adds `my_covering_club_ids()`. Remote check: authenticated has no INSERT/UPDATE on `club_coaches` (DELETE kept), policies left `club_coaches_select`/`club_coaches_delete`, trigger `BEFORE INSERT OR UPDATE OF club_id, coach_profile_id`; anon cannot execute the three access functions, authenticated keeps only `subscriber_has_access`; `hold_club_checkout_plan` service_role only; `my_covering_club_ids` authenticated and service_role. A rolled-back hold on a trial club gave limit none → 3 during Checkout → none after expiry. The same approval covered deploying `create-subscription-checkout` v11, `admin-extend-subscription` v3, `admin-refund-payment` v6, `sync-subscription-prices` v9, `setup-subscription-webhook` v10 (verify_jwt true). Isolated SQL test `supabase/tests/run-subscription-security-fixes.ps1` (before/after).
- `00124_active_admin_guards.sql` — applied as `20261106095946` (`active_admin_guards`) on 2026-11-06 under the same approval and route. Bug #1340: `private.caller_is_active_admin()` (role ADMIN, enabled, not deleted) replaces the role check in `get_admin_payments()` (body from 00120) and `get_admin_subscriptions()` (body from 00122); live md5 matched both files before the change. New source md5: `get_admin_payments` `a746f769672f0790c3278e743dae19ec`, `get_admin_subscriptions` `1243f27a663fb5ba8203df0afeab407a`; grants unchanged (authenticated executes, anon does not). Covered by `run-admin-subscriptions.ps1` and `run-admin-payments-refunds.ps1`.
- `00125_revoke_subscriber_access_rpc.sql` — applied as `20261106121404` (`revoke_subscriber_access_rpc`) on 2026-11-06, after `production` reached `7df14d9` (contains PR #398, the coach subscription page that calls `my_covering_club_ids()`) and the owner approved it on a decision card („Da, aplică și verifică”, 12:13:41Z), from a cloud thread through the Management API `database/migrations` endpoint. Bug #1342 step 2: `subscriber_has_access` is no longer executable by anon or authenticated (only postgres and service_role). Remote check: `has_function_privilege` false for anon and authenticated; 21/21 live role checks pass (a coach gets 42501 from `subscriber_has_access` and still loads `my_covering_club_ids`); the coach subscription page on motionromania.ro loads at 1440×900 and 375×812 with no console errors.
- `00126_camp_enrollments_accepted_coaches.sql` — applied as `20261106111429` (`camp_enrollments_accepted_coaches`) on 2026-11-06 after the owner approved it on a decision card („Da, merge + aplică 00126”, 11:13:56Z), from a cloud thread through the Management API `database/migrations` endpoint. Live md5 after the change `4294162a6a9a72d0bdc21badd58895eb` (matches the file). Bug #1363: `pot_vedea_inscrierile_taberei` (body from 00028, live md5 `47bf27b1bc749a02bcd860f890e135ea` checked on 2026-11-06) now requires `camp_coaches.status = 'accepted'`, so invited or declined coaches no longer read camp enrollments or, through `camp_enrolled_child_ids` / `children_select`, the children's records. The migration refuses to run if the live body differs from 00028. Isolated test: `supabase/tests/run-camp-enrollment-coach-visibility.ps1`.
- `00127_subscription_cancellation_email.sql` — applied as `20261106111434` (`subscription_cancellation_email`) on 2026-11-06 for To-Do #267, after the owner approved it on a decision card („Da, aplică și testează”, 11:14:06Z), from a cloud thread through the Management API `database/migrations` endpoint. Adds `CANCELLATION_CONFIRMED` to the `subscription_email_log.kind` CHECK so `send-subscription-emails` can confirm a cancellation once (spec #609, #623). Number 00127 because 00126 belongs to `camp_enrollments_accepted_coaches` (`20261106111429`). No data, grant or policy change. Remote check: the CHECK lists the six kinds. The same approval covered deploying `stripe-subscription-webhook` v10 (verify_jwt false; an unsigned POST returns 400) and `send-subscription-emails` v3 (verify_jwt true). Live test in Stripe TEST on master-- with UI Audit Club TM: a Club Start payment now writes `subscription_invoices` (Visa 4242) from `invoice.paid`, and the five email kinds were rendered and accepted by Resend; the test rows were cleaned afterwards.
- `00128_club_activity_enrollment_counts.sql` — applied as `20261106120526` (`club_activity_enrollment_counts`) on 2026-11-06 after the owner approved it on a decision card („Da, aplică 00128”, 12:05:17Z), from a cloud thread through the Management API `database/migrations` endpoint. Remote check: SECURITY DEFINER, `search_path=""`, EXECUTE for `authenticated` but not `anon`; as the DEMO club owner it returns that club's counts, as another club's owner it raises 42501. UI sections #3288/#3290: adds `public.club_activity_enrollment_counts(p_club_id)` (SECURITY DEFINER, `search_path = ''`), which returns only per-activity ACTIVE and PENDING enrollment counts for the club's activities, for the club owner or an admin (same ownership check as `club_coach_contacts`; otherwise 42501). Executable by `authenticated` only. `enrollments_select` is unchanged, so the club still cannot read who enrolled in an activity.
- `00129_camp_access_active_accounts.sql` — applied as `20261106121827` (`camp_access_active_accounts`) on 2026-11-06 after the owner approved it on a decision card („Da, merge + aplică 00129”, 12:10:11Z), from a cloud thread through the Management API `database/migrations` endpoint, right after PR #411 merged (325a4dc). The live md5 of the four functions matched before the change. New source md5: `get_my_role` `632a7f096922188dee3bd822d2556de6`, `pot_administra_tabara` `609d7125109d27836c3c1adf5e696be8`, `pot_vedea_inscrierile_taberei` `9cce4be904eeecabf0806bf2318fd15c`, `raspunde_invitatie_tabara` `56659f24b6cc6240cb9b482716de72a7`, `private.caller_is_active` `24004d650d1837edfeb08655721a90e1` (anon and authenticated cannot execute it). Remote read-only check: anon, the camp owner, the accepted coach, the parent and an active admin keep their access, an unrelated coach sees nothing; the disabled-account cases are proven by the isolated test, as production has no disabled account. Bugs #1364 and #1365 from the read-only camp enrollments RLS review (To-Do #307, report `verificari/rls-camp-enrollments/raport.md`). Adds `private.caller_is_active()` (enabled, not deleted; not executable by clients); `get_my_role()` returns NULL for a disabled or deleted account, and `pot_administra_tabara()` / `pot_vedea_inscrierile_taberei()` require an active caller, so a disabled admin, club, camp-owner coach or accepted coach no longer reads camp enrollments or children's records. `raspunde_invitatie_tabara()` answers only an `invited` row, so a declined invitation stays declined until the organizer invites again. The migration refuses to run unless the four live bodies match the md5 checked on 2026-11-06 (`get_my_role` `254d68c8…`, `pot_administra_tabara` `79bc481a…`, `pot_vedea_inscrierile_taberei` `4294162a…`, `raspunde_invitatie_tabara` `47d284ff…`). Number 00129 because 00128 is reserved for the club activities build (#3288/#3290). Isolated test: `supabase/tests/run-camp-access-active-accounts.ps1` (before/after).
- `00130_competition_categories_per_route.sql` — applied as `20261106131836` (`competition_categories_per_route`) on 2026-11-06 after the owner approved it on a decision card („Da, aplică 00130”, 13:17:58Z), from a cloud thread through the Management API `database/migrations`. Competition age categories: the no-overlap exclusion constraint now also compares `route_id`, so each route has its own age ranges and the same age may appear on several routes. Verified remotely: constraint definition includes `route_id WITH =`; no existing category overlaps on the same route (0 rows in `competition_age_categories` at apply time).
- `00131_payments_organizer_access.sql` — applied as `20261106130337` (`payments_organizer_access`) on 2026-11-06 for bug #1367 (To-Do #320, PR #415), after the owner approved it on a decision card („Aplică migrarea 00131”, 13:03:24Z), from a cloud thread through the Management API `database/migrations` endpoint. Drops `payments_competition_staff_select` (00072) and recreates `payments_select` without the course/activity coach and course club owner branches (00068): only the child's parent, the enrolled adult and an active ADMIN read `payments`. Organizers keep their screens through `get_cash_payments()`, `get_competition_cash_payments()` and `get_card_payments_month()`. Side effect: the coach branch of `invoices_select` reads through `payments` and no longer matches (0 invoices, not read by the app). The migration refuses to run when the live policies differ from 00068/00072. Remote check: four policies left on `payments`; simulated JWTs in a READ ONLY transaction: two course coaches see 0 payments (before: 6 and 2 full rows), an activity coach who is also a parent sees only their own 1, a parent sees their 7, an active admin all 9; `get_cash_payments()` and `get_card_payments_month()` still answer for coaches. Isolated SQL test `supabase/tests/payments-organizer-access.sql` (CI step in `contracts`).
- `00132_staff_access_active_accounts.sql` — applied as `20261106133650` (`staff_access_active_accounts`) on 2026-11-06 for bug #1366 (To-Do #323, PR #418), after the owner approved it on a decision card („Aplică migrarea 00132”, 13:36:05Z), from a cloud thread through the Management API `database/migrations` endpoint. The ten live md5 and both policy guards matched right before the apply. New source md5: `my_club_ids` `9569ab5fc85a106ce3f952ff0a4e4aeb`, `coach_enrolled_child_ids` `dc5c06cf3477d62bfbed45b174491784`, `club_enrolled_child_ids` `b8a2992878fc91544e080be24f5ce86a`, `pot_administra_curs` `501a7ddff590f09d2413bbf6ef7bc09a`, `pot_administra_activitate` `7830afce7449e5b324f271ce3b48bb96`, `pot_administra_concurs` `f3a85edbeb1c802ce0ada9d2daf05729`, `can_view_competition_registrations` `f620b44c61bfdedc0263accf72623263`, `respond_to_competition_invitation` `a4368fe02228b74126edbced64f2dd46`, `get_cash_payments` `0c703c6933ec44ae9c8a18731bae2343`, `get_card_payments_month` `2bb0b4750a747b0b93f5d26febc001a1`; grants unchanged. Remote read-only check with simulated JWTs: three course/activity coaches, a club owner, an active admin and a parent see the same children and enrollments as their offers hold (for example 6/6 and 3 children over 7 enrollments), `get_cash_payments()` and `get_card_payments_month()` still answer for a coach and a club, anon gets nothing; production has no disabled or deleted account, so the disabled cases are proven by the isolated test. Number 00132 because 00130 is `competition_categories_per_route` and 00133 belongs to another branch. A disabled or deleted coach or club no longer reads the children, enrollments, attendance and competition registrations of their courses, activities and competitions, and no longer gets the cash payment list or the monthly card total. `private.caller_is_active()` (00129) is now required by `my_club_ids()`, `coach_enrolled_child_ids()`, `club_enrolled_child_ids()`, `pot_administra_curs()`, `pot_administra_activitate()`, `pot_administra_concurs()` (now `search_path = ''`), `can_view_competition_registrations()` and `respond_to_competition_invitation()` (42501 for an inactive caller); `get_cash_payments()` and `get_card_payments_month()` read the role only from an active profile. `enrollments_select` and `attendance_select` are recreated with the course/activity coach and club owner branches behind `get_my_role() IS NOT NULL`; through them `monthly_payments_select` and `invoices_select` close too. Parent and enrolled-adult branches are unchanged, as in 00129. Writes on a coach's own offers that compare `auth.uid()` directly stay open; blocking the account in Supabase Auth on deactivation is To-Do #326. The migration refuses to run unless the ten live bodies match the md5 checked on 2026-11-06 (`my_club_ids` `9c8cb14b…`, `coach_enrolled_child_ids` `27383413…`, `club_enrolled_child_ids` `599ded5a…`, `pot_administra_curs` `52ae6bfb…`, `pot_administra_activitate` `7e2495d2…`, `pot_administra_concurs` `d4a21bfd…`, `can_view_competition_registrations` `8e05b15a…`, `respond_to_competition_invitation` `d746b7ee…`, `get_cash_payments` `dc644f94…`, `get_card_payments_month` `31a3036c…`) and both policies still have their old branches. Isolated test: `supabase/tests/run-staff-access-active-accounts.ps1` (before/after, 11 roles).
- `00133_competition_podium_and_birth_date_access.sql` — applied as `20261106133139` (`competition_podium_and_birth_date_access`) on 2026-11-06 for bugs #1368 and #1369 (To-Do #324, PR #417), after the owner approved it on a decision card („Aplică migrarea 00133”, 13:31:25Z), from a cloud thread through the Management API `database/migrations` endpoint. The insert, update and delete policies on `competition_podium_results` keep `can_edit_competition_podium()` and add: once a category is published, only `pot_administra_concurs()` (organizing club or coach, active admin) changes its places; accepted invited coaches still edit unpublished categories (owner decision „Doar organizatorul”, 2026-11-06 13:17Z). The table-level `SELECT` on `competition_registrations` for `authenticated` becomes a column grant without `adult_birth_date`; service_role still reads it. The migration refuses to run when the live policies, the `can_edit_competition_podium` source (md5 `03b55ae2`) or the grants differ from 00072/00073. Isolated SQL test `supabase/tests/competition-podium-and-birth-date-access.sql` (CI step in `contracts`). Remote check: the three write policies carry the publication condition; `authenticated` has no table-level grant and SELECT on 12 columns, none on `adult_birth_date`; simulated organizer JWT in a READ ONLY transaction: reading `adult_birth_date` is refused (42501), the other columns and the coach competitions list still answer.
- `00134_reject_inactive_account_requests.sql` — applied as `20261109125424` (`reject_inactive_account_requests`) on 2026-11-09 for To-Do #333 (PR #427), after the owner approved it on a decision card („Aplică migrarea 00134”, 12:54:02Z), from a cloud thread through the Management API `database/migrations` endpoint. Before the apply, `authenticator` had no `pgrst.db_pre_request` and production had no disabled or deleted profile. Creates `public.reject_inactive_account()` (SECURITY DEFINER, `search_path = ''`, source md5 `0faa4503471a95c74cdc51918a409c25`, EXECUTE for anon/authenticated/service_role, not PUBLIC) and registers it as `pgrst.db_pre_request` on `authenticator`, then reloads PostgREST. Every Data API request from a profile with `enabled = false` or `deleted_at` set is refused with HTTP 403 and code `account_disabled` / `account_deleted`; anon, service_role and profile-less callers pass. It closes the up-to-60-minute window (`jwt_exp` 3600) in which a disabled account kept writing through policies that compare `auth.uid()` directly, after the Auth ban from To-Do #326. Storage and Realtime do not run the pre-request. The migration refuses to run when a pre-request is already set. Rollback: `ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';`. Isolated test `supabase/tests/reject-inactive-account-requests.sql` (CI step in `contracts`, Postgres with supautils, applied as `postgres`); local PostgREST v13.0.7 check: a disabled coach's announcement insert went from 201 to 403. Remote check after the apply: setting present, function md5 matches, anon REST 200, QA coach and admin sign in and read `my_profile()` and `courses` with 200.
- `00135_restrict_anon_profiles.sql` — applied as `20261109141417` (`restrict_anon_profiles`) on 2026-11-09 for bug TT #1380 (PR #432, merged b4644b7), after the owner approved it on a decision card („Aplică migrația 00135”, 14:13:54Z), from a cloud thread through the Management API `database/migrations` endpoint. Remote check after the apply: `pg_policies` shows `profiles_select` (authenticated, `true`) and `profiles_select_anon` (anon, `is_public_profile`); anon REST `profiles` returns ADMIN 1, CLUB 5, COACH 10, no PARENT; every course and coach profile still embeds its coach name; 13 public pages on master-- render at 1440/768/375 with no console errors. Splits `profiles_select`: `authenticated` keeps `USING (true)`; new `profiles_select_anon` lets `anon` read only profiles returned by `public.is_public_profile(uuid)` (SECURITY DEFINER, `search_path = public, pg_temp`, EXECUTE for anon/authenticated, not PUBLIC): role COACH/CLUB, a coach profile or club ownership, coach of a course/activity/camp/competition, or a parent with a non-empty comment in `coach_ratings`/`course_ratings`. Read-only production count before the change: anon would see 10/10 COACH, 5/5 CLUB, 1/8 ADMIN (has a coach profile and teaches a course), 0/10 PARENT. Isolated test `supabase/tests/restrict-anon-profiles.sql` (CI step in `contracts`). Rollback: `DROP POLICY profiles_select_anon ON public.profiles; DROP POLICY profiles_select ON public.profiles; CREATE POLICY profiles_select ON public.profiles FOR SELECT TO anon, authenticated USING (true); DROP FUNCTION public.is_public_profile(uuid);`.
- `00136_stripe_connect_columns_service_only.sql` — applied as `20261109174837` (`stripe_connect_columns_service_only`) on 2026-11-09 for bug TT #1381 (PR #431, merged 1488d55), after the owner approved it on a decision card („Aplică migrația 00136”, 17:48:16Z), from a cloud thread through the Management API `database/migrations` endpoint. Remote check after the apply: function present (`prosecdef = false`, `search_path = ""`, source md5 `300ccf29d79ae316d6a5e06015d01852`, no EXECUTE for authenticated), both triggers enabled; a rolled-back probe as a real coach owner got 42501 when changing `stripe_charges_enabled` and could still update `bio`; existing rows untouched (2 coaches and 1 club with a Stripe account). Adds `public.guard_stripe_connect_columns()` (SECURITY INVOKER, `search_path = ''`, no EXECUTE for PUBLIC/anon/authenticated) as BEFORE INSERT OR UPDATE triggers `coach_profiles_stripe_connect_guard` and `clubs_stripe_connect_guard`. When the caller role is `authenticated` or `anon`, an UPDATE that changes `stripe_account_id`, `stripe_onboarding_complete`, `stripe_charges_enabled` or `stripe_payouts_enabled` fails with 42501, and an INSERT gets those columns reset to NULL/false. `service_role` (edge functions `stripe-connect`, `stripe-connect-webhook`, `register-coach`, `register-club`, all via `supabaseAdmin`) and `postgres` pass. A column REVOKE is not enough because both tables grant table-level INSERT/UPDATE to anon and authenticated. Isolated test `supabase/tests/stripe-connect-columns-guard.sql` (CI step in `contracts`). Rollback: `DROP TRIGGER coach_profiles_stripe_connect_guard ON public.coach_profiles; DROP TRIGGER clubs_stripe_connect_guard ON public.clubs; DROP FUNCTION public.guard_stripe_connect_columns();`.
- `00137_revoke_client_grants_foreign_bot_tables.sql` — applied as `20261111091253` (`revoke_client_grants_foreign_bot_tables`) on 2026-11-11 for bug TT #1382 (To-Do #386), after the owner chose „Închide accesul” on a decision card (09:09:10Z), from a cloud thread through Supabase MCP `apply_migration`, after a rolled-back dry run showed the expected ACLs. The `etoro_s3_*`, `revx_*`, `revx_b_*`, `revx_c_*` tables, their lease functions, pg_cron jobs 5 and 6 and the edge functions `revx-opt6`, `revx-opt6b`, `revx-opt6c`, `revx-widget`, `etoro-s3`, `etoro-probe` are the owner's own trading bots, not Motion; their six migrations (`20261031081624` … `20261103085519`) were applied remotely without repo files and must not be dropped or changed by Motion work. `etoro_s3_control/lease/log/state/status` and `revx_widget` had kept Supabase's default ALL grants for `anon` and `authenticated` (RLS on, 0 policies), and all seven bot `bigserial` sequences kept USAGE/SELECT/UPDATE for them. The migration revokes all of these (84 table grants, 42 sequence grants), skipping objects that do not exist, so it is a no-op on local databases. `postgres` and `service_role` are untouched. Remote check after the apply: 0 client grants left on the 13 objects; anonymous REST reads return 42501; `authenticated` gets 42501; `service_role` still reads the tables; cron jobs 5 and 6 kept succeeding and `revx_b_status`/`revx_c_status` kept updating every minute. Rollback: `GRANT ALL ON TABLE public.etoro_s3_control, public.etoro_s3_lease, public.etoro_s3_log, public.etoro_s3_state, public.etoro_s3_status, public.revx_widget TO anon, authenticated; GRANT ALL ON SEQUENCE public.etoro_s3_log_id_seq, public.revx_log_id_seq, public.revx_ledger_id_seq, public.revx_b_log_id_seq, public.revx_b_ledger_id_seq, public.revx_c_log_id_seq, public.revx_c_ledger_id_seq TO anon, authenticated;`.
- `00138_podium_minor_names.sql` — applied as `20261111093323` (`podium_minor_names`) on 2026-11-11 for To-Do TT #391 (PR #438), after the owner approved it on a decision card („Aplică migrația 00138”, 09:32:52Z), from a cloud thread through Supabase MCP `apply_migration`. Remote check after the apply: source md5 `d42ebc9db5255944d07bd438eed2e6cd`, SECURITY DEFINER, EXECUTE for anon/authenticated/service_role and not PUBLIC, `get_competition_podium_candidates` md5 unchanged (`7f2ab0edd127240e6f51a640eb14b795`); anonymous REST call to the RPC answers 200 (`[]`, production has no published podium yet). Replaces `get_published_competition_podium(uuid)` (SECURITY DEFINER, EXECUTE for anon/authenticated) so the public podium shows a child as first names plus the initial of the last word („Ana Maria I.”). A participant counts as a child when the enrollment has `child_id` or `age_at_registration < 18`; adults keep the full name; a one-word name is shown as it is. Owner decision on a card, 2026-11-11 09:17Z („Prenume + inițiala”). Signature, grants, row order and `get_competition_podium_candidates` (organizer panel, full names) are unchanged, so the app needs no new version. Read-only check on 2026-11-11: anon has no SELECT policy on `children`, `enrollments` or `competition_registrations` and no anon-readable view touches them; the podium function is the only public path to a child's name. The migration refuses to run unless the live source md5 is `c47a0cdb7ba690a32a3fe20c48501aef` (00073 text, CRLF). New source md5 `d42ebc9db5255944d07bd438eed2e6cd`. Rolled-back dry run on production 2026-11-11 (DO block ending in an exception): guard passed, new md5 as above, SECURITY DEFINER kept, anon/authenticated EXECUTE, no PUBLIC, candidates md5 unchanged (`7f2ab0ed…`); live md5 still `c47a0cdb…` afterwards. Isolated test `supabase/tests/podium-minor-names.sql` (CI step in `contracts`). Rollback: recreate the 00073 body (script `verificari/podium-nume-copii-391/revenire-00138.sql` in the project files restores md5 `c47a0cdb…`).
- `00139_competition_routes_optional_gpx.sql` — applied as `20261111103853` (`competition_routes_optional_gpx`) on 2026-11-11 for To-Do TT #393 (PR #442, merged as `f672b8c`), after the owner approved it on a decision card („Aplică migrația 00139”, 10:37:48Z), from a cloud thread through Supabase MCP `apply_migration`. Remote check after the apply: source md5 without CR `62a6e4ad6080af5aab11b6a518c58d24` (`save_competition_registration`) and `4ddd98563655cb62d9ff80cd213ba6a0` (`valid_competition_price_snapshot`), equal to the file; the snapshot column is nullable with the new CHECK; ACLs unchanged; the validator accepts a snapshot with `gpxStoragePath: null`. The edge functions `validate-competition-registration` (v13), `create-competition-registration` (v13), `create-payment-intent` (v23) and `create-checkout-session` (v16) were deployed from `f672b8c` the same day after a second card („Publică cele 4 funcții”, 10:37:50Z), `verify_jwt` kept on; each answers 401 without a session. Owner decision 2026-11-11 10:00:15Z, option „A. GPX opțional (probe)”. Makes the GPX optional so a pool-only competition can take registrations: `competition_registrations.gpx_storage_path_snapshot` becomes nullable and its CHECK accepts NULL; `valid_competition_price_snapshot` accepts `gpxStoragePath: null` (the key stays required); `save_competition_registration` checks the storage object only when the route has a GPX path. Signatures, grants, `route_id` NOT NULL and the per-route age overlap rule are unchanged. The migration refuses to run unless both live bodies match 00072 (md5 without CR: `af6b6dc188abc59c58546b342d252f4a`, `d9ee7a21b0f7eba3510ad70f407826d2`; verified read-only on production 2026-11-11). Production had 0 competition routes and 0 registrations at that check. Isolated test: `supabase/tests/competition-offers-and-coaches.sql`. Rollback: project files `verificari/concursuri-fara-trasee/revenire-00139.sql` (refuses while a registration without GPX exists; restores the 00072 bodies exactly, checked in an isolated database).
- `00140_restrict_authenticated_profiles.sql` — applied as `20261111102427` (`restrict_authenticated_profiles`) on 2026-11-11 for bug TT #1396 (PR #443), after the owner approved it on a decision card („Aplică migrația 00140”, 10:24:15Z), from a cloud thread through the Management API `database/migrations` endpoint. Replaces `profiles_select` for `authenticated` (was `USING (true)`): a signed-in account reads a profile when it is its own, when `is_public_profile(id)` is true (the anon rule from 00135), when the profile is the `adult_profile_id` of an enrollment the caller can already see, when it is the `author_user_id` of a course announcement the caller can already read, or when the caller is ADMIN. The last two branches run under the caller's RLS on `enrollments` and `course_announcements`; no policy on another table reads `profiles`, so there is no recursion. Column grants and `profiles_select_anon` are unchanged. The migration refuses to run unless the live policy is still `USING (true)` for `authenticated`. Rolled-back dry run on production before the apply (DO block ending in an exception): every one of the 33 accounts saw 33 profiles before; after, parent, coach, club and a session without a profile see COACH 10, CLUB 5, ADMIN 1 plus their own; admin sees 33; for each account 0 profiles referenced by rows it can read (offer coaches, coach profiles, club owners, adult enrollees, announcement authors, location creators, reviewers with comment) became hidden. Remote check after the apply: `pg_policies` shows the new expression; REST `profiles` with the four test accounts returns ADMIN 33 (8/10/10/5), CLUB and COACH 16, PARENT 16 + own; anon unchanged (COACH 10, CLUB 5, ADMIN 1); courses and coach profiles still embed every coach name; browser check on master-- at 1440 and 375 for the four roles (home, coaches, course, coach detail, parent announcements with author, coach and club panels, club coaches, admin users/courses/locations/camp participants/announcements). Isolated test `supabase/tests/restrict-authenticated-profiles.sql` (CI step in `contracts`). Rollback: `DROP POLICY profiles_select ON public.profiles; CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated USING (true);`.
- `00141_photo_bucket_limits_and_active_writes.sql` — applied as `20261111111035` (`photo_bucket_limits_and_active_writes`) on 2026-11-11 for bug TT #1397 (PR #447), after the owner approved it on a decision card („Aplică migrația 00141”, 11:10:26Z), from a cloud thread through the Management API `database/migrations` endpoint. Sets `file_size_limit = 10485760` and `allowed_mime_types = image/jpeg, image/png, image/webp, image/gif` on `activity-photos`, `camp-photos`, `club-assets`, `coach-photos`, `competition-photos`, `course-photos`, `sport-photos` (were NULL); `coach-photos` owner insert/update/delete now `TO authenticated` and require `get_my_role() = 'COACH'` (were any role, `public`); `child_photos_parent_all` split into select/delete on the own folder (no active check, account erasure needs it) and insert/update requiring an active PARENT; `announcement_media_owner_insert/delete` require `get_my_role() IS NOT NULL` (the course-coach branch had no active-account check, Storage API skips `reject_inactive_account`); `competition_routes_storage_delete` compares `route.gpx_storage_path` with `objects.name` instead of `route.name`. The migration refuses to run if a photo bucket already has limits or a replaced policy is missing. Rolled-back dry run on production before the apply: before, the test parent could insert into `coach-photos` and the test coach into `child-photos`; after, both refused while the coach's own photo and the parent's child photo still inserted; the rollback script restored policies and buckets identically. Remote check after the apply: `schema_migrations` row above, the seven buckets show the new limits, `pg_policies` shows the new names and expressions; Storage API with the test accounts: coach JPEG in own folder 200 (deleted), coach `text/html` 415, coach 11 MiB JPEG 413, parent JPEG in `coach-photos` 403, admin JPEG in `course-photos` 200 (deleted), admin SVG 415; browser on master-- at 1440 and 375: the coach profile photo upload reaches Storage with 200 (the `coach_profiles` write was blocked on purpose and the app removed the uploaded file; 0 test objects left). Isolated test `supabase/tests/photo-bucket-limits-and-active-writes.sql` (CI step in `contracts`). Rollback: `verificari/stocare-poze-1397/revenire-00141.sql` in the project files (restores the previous policies and NULL bucket limits).
- `00142_parent_entrance_checkin.sql` — applied as `20261112091238` (`parent_entrance_checkin`) on 2026-11-12 for To-Do TT #395 (milestone #20, PR #452), after the owner approved it on a decision card („Aplică migrația 00142”, 09:08:29Z), from a cloud thread through the Management API `database/migrations` endpoint. Adds `public.coach_entrance_codes` (one printed entrance code per coach; RLS on, no policies, no anon/authenticated grants), internal `entrance_code_owner(uuid)` (service_role only) and four SECURITY DEFINER RPCs with `search_path = public, pg_temp`, EXECUTE for authenticated and service_role only: `get_coach_entrance_code(uuid)` / `rotate_coach_entrance_code(uuid)` (active COACH for itself, ADMIN for any coach), `entrance_checkin_options(text)` and `entrance_checkin(text, uuid, uuid, uuid)` (active PARENT, own children, course sessions of the code's coach from 15 minutes before the start to the end, exactly one ACTIVE course enrollment with a session left). The debit reuses the occurrence+child advisory lock and `attendance_accounting.qr_processed` of `record_attendance_transaction` (unchanged, md5 `a553d58a5faca73940d1bdaf6e29ffbd`), so parent and coach scans consume at most one session; a manual ABSENT/clear refuses the check-in (`MANUAL_OVERRIDE`). No existing object changed, no row written. Remote check: five function md5s equal the file, anon has no EXECUTE, authenticated cannot execute the helper or read the table, 0 rows; with the test accounts an unknown code returns `INVALID_CODE` to the parent and `FORBIDDEN` to the coach, anon gets 42501. Isolated SQL test `supabase/tests/parent-entrance-checkin.sql` plus concurrency cases in `run-parent-entrance-checkin.ps1` (App CI). Types were added in the generator's format. Rollback: `verificari/qr-intrare-395/revenire-00142.sql` in the project files.
- `00143_announcement_media_limits.sql` — applied as `20261112094830` (`announcement_media_limits`) on 2026-11-12 for To-Do TT #423 (PR #456), after the owner approved it on a decision card („Aplică migrația 00143”, 09:48:19Z), from a cloud thread through the Management API `database/migrations` endpoint. Sets `announcement-media` (private) to `file_size_limit = 52428800` and `allowed_mime_types = image/jpeg, image/png, image/webp, image/gif, video/mp4, video/quicktime, video/webm`; storage policies unchanged (00141 write rules). The bucket held 0 objects before the change. Remote check: bucket settings as above, the three `announcement_media_*` policies present. Live Storage API as ADMIN: JPEG, small MP4 and MOV 200 (then removed), SVG/HTML/AVI 415, 51 MiB MP4 413. Isolated SQL test `supabase/tests/announcement-media-limits.sql` in CI (`contracts`). Rollback: reset both columns to NULL. Types are unchanged (bucket settings only).
- `00144_club_manual_attendance.sql` — applied as `20261118103910` (`club_manual_attendance`) on 2026-11-18 for To-Do TT #519 (PR #463), after the owner approved it on a decision card („Aplică migrările 00144 și 00145”, 10:38:53Z), from a cloud thread through the Management API `database/migrations` endpoint. Replaces `record_attendance_transaction(uuid, jsonb)` (live source was the 00105 one, md5 `a553d58a5faca73940d1bdaf6e29ffbd`; new md5 `013184e07a7ae6ff032a191f3f19a0e3`): an enabled CLUB account that owns the approved club of the course may record manual attendance; a club request with `qrToken` or for an unknown session returns `FORBIDDEN`. COACH and ADMIN paths, balance rules, receipts, locks, the start guard and grants (service_role only) are unchanged. No row written. Remote check: md5 equals the file, SECURITY DEFINER with `search_path = public, pg_temp`, anon and authenticated have no EXECUTE. Isolated SQL test `supabase/tests/transactional-attendance.sql` (club cases) in CI. Rollback: re-run the `CREATE OR REPLACE FUNCTION` statement of `00105_attendance_after_session_start.sql`. Types are unchanged.
- `00145_club_activity_attendance_roster.sql` — applied as `20261118103912` (`club_activity_attendance_roster`) on 2026-11-18 for feature TT #522 point 1 (PR #463), on the same owner card. Adds SECURITY DEFINER `activity_attendance_roster(uuid)` with `search_path = ''`, EXECUTE for authenticated and service_role only: child id, name, birth date and attendance mark for ACTIVE enrollments of an activity the caller administers (`pot_administra_activitate`; a CLUB account also needs an approved club), otherwise 42501. No policy or existing object changed, no row written. Remote check: md5 `f0b300e2481461cc34047dbd2b42c1bd` equals the file; anon gets 401, the parent test account gets 42501 on a club activity, the club test account reads the two enrolled children of its test activity from `/club/attendance`. Isolated SQL test `supabase/tests/club-activity-attendance-roster.sql` in CI. Rollback: `DROP FUNCTION public.activity_attendance_roster(uuid);`. Types were added in the generator's format.
- `00146_club_head_coach.sql` — applied as `20261119145204` (`club_head_coach`) on 2026-11-19 for feature TT #691, after the owner approved it on a decision card („Aplic migrația 00146 (marcaj Fondator) în baza de producție?” → „Da, aplic-o”, 14:46Z). Adds `club_coaches.is_head boolean not null default false` (the 4 existing rows got `false`), the partial unique index `club_coaches_one_head_per_club` (at most one founder per club) and SECURITY DEFINER `set_club_head_coach(uuid, uuid)` with `search_path = ''`, EXECUTE for authenticated and service_role only: the active club owner or an admin moves or clears the mark (null clears), a coach outside the club gets P0002, anyone else 42501; it locks the club row so two simultaneous marks do not collide. No client UPDATE policy was added. Remote check: md5 `50b6bd7c5dbb65d43455137248402302` equals the file; anon gets 401 and the parent test account 42501; anon reads `is_head`. Isolated SQL test `supabase/tests/club-head-coach.sql` in CI. Rollback: `DROP FUNCTION public.set_club_head_coach(uuid, uuid); DROP INDEX public.club_coaches_one_head_per_club; ALTER TABLE public.club_coaches DROP COLUMN is_head;`.
- `00148_course_packages.sql` — applied as `20261120090051` (`course_packages`) on 2026-11-20 for feature TT #696 (PR #466), after the owner approved it on a decision card („Aplic migrația 00148 (pachete la cursuri) în baza de producție?” → „Da, aplic-o”, 09:00:43Z), from a cloud thread through the Management API `database/migrations` endpoint. Adds table `course_packages` (RLS on; SELECT for anon/authenticated through the course's own RLS; no client INSERT/UPDATE/DELETE; positions 0–3 unique per course, so at most 4; `validity` NONE or CALENDAR_MONTH) and SECURITY DEFINER `save_course_packages(uuid, jsonb)` with `search_path = ''`, EXECUTE for authenticated and service_role only: locks the course (`FOR NO KEY UPDATE`), checks `pot_administra_curs`, replaces the list keeping ids, refuses CALENDAR_MONTH (0A000) until #698. No existing object or row changed. Remote check: md5 `e12b34e733445a45bcd3529d52af1369` equals the file; 0 rows; anon reads the table (200) and gets 401/42501 on the function; authenticated has no INSERT. Isolated SQL test `supabase/tests/course-packages.sql` in CI. Rollback: `DROP FUNCTION public.save_course_packages(uuid, jsonb); DROP TABLE public.course_packages;` (`/mnt/project-files/verificari/pachete-696/revenire-00148.sql`). Types were added in the generator's format.
- `00147_course_session_renewal.sql` — applied as `20261120092438` (`course_session_renewal`) on 2026-11-20 for feature TT #695 (PR #467), after the owner approved it on a decision card („Aplic migrația 00147 pentru reînnoire în baza de producție?” → „Aplică 00147”, 09:24:25Z), from a cloud thread through the Management API `database/migrations` endpoint. Adds the partial unique index `payments_one_open_per_enrollment` (at most one PENDING/FAILED payment per enrollment; production had 0 payments) and SECURITY INVOKER `start_course_renewal(uuid, uuid, text, jsonb, jsonb, jsonb)` with `search_path = ''`, EXECUTE for service_role only: a PARENT buys more sessions on an ACTIVE course enrollment of their own child at today's per-session price (at most 100); an open renewal Stripe has not started is replaced, a started one can only be resumed; records the checkout acceptance. `apply_enrollment_payment_result` is unchanged and adds the confirmed quantity. No existing object or row changed. Remote check: md5 `079fb697c43b993d4023c71f41ab1a82` equals the file; anon and authenticated have no EXECUTE; the index definition matches. Edge functions `create-enrollment` (v26), `validate-enrollment` (v20), `create-payment-intent` (v24), `create-checkout-session` (v17) deployed from be1ead9 after the owner's card (09:24:34Z); without a token they return 401, a parent gets 404 for an unknown enrollment and 400 above 100 sessions. Isolated SQL test `supabase/tests/course-session-renewal.sql` in CI. Rollback: redeploy the four functions from master 1abdd24, then `/mnt/project-files/verificari/reinnoire-695/revenire-00147.sql` (drops the function and the index). `start_course_renewal` was added to `database.types.ts` in the generator's format (other live drift left alone).
- `00149_course_package_checkout.sql` — applied as `20261120100949` (`course_package_checkout`) on 2026-11-20 for feature TT #697 (PR #468), after the owner approved it on a decision card („Aplic migrația 00149 și cele 4 funcții de plată în producție?” → „Aplică 00149 și funcțiile”, 10:09:34Z), from a cloud thread through the Management API `database/migrations` endpoint. A guard first checked the live md5 of `save_enrollment_batch` (00068), `start_course_renewal` (00147) and `valid_enrollment_price_snapshot` (00072). Adds price snapshot schemaVersion 3 (one payment = one course package, total in `sourcePackageAmount`): IMMUTABLE `valid_course_package_price_snapshot(jsonb, bigint, text)` (EXECUTE authenticated and service_role, used by the payments CHECK through `valid_enrollment_price_snapshot`) and SECURITY INVOKER `course_quote_matches_offer(uuid, jsonb)` (service_role only), which re-reads the package from `course_packages`. `save_enrollment_batch` and `start_course_renewal` use it as their course price check. Courses with packages accept only their current NONE packages; courses without packages keep the per-session price. No table or row changed; production had 0 payments and 0 packages. Remote check: the md5 of all five functions equals the local test database after the file, ACLs as above. Edge functions `validate-enrollment` (v21), `create-enrollment` (v27), `create-payment-intent` (v25), `create-checkout-session` (v18) deployed from 3a68c698 right after, on the same card; without a token and with the anon key they return 401 from the booted function. Isolated SQL test `supabase/tests/course-package-checkout.sql` in CI. Rollback: redeploy the four functions from 0c7fee85, then `/mnt/project-files/verificari/checkout-pachet-697/revenire-00149.sql` (refuses while v3 payments exist).
- `00150_course_monthly_packages.sql` and `00151_course_monthly_package_attendance.sql` — applied together as `20261120110249` (`course_monthly_packages`) and `20261120110302` (`course_monthly_package_attendance`) on 2026-11-20 for feature TT #698 (PR #469), after the owner approved both on one decision card („Aplic acum în producție migrațiile 00150 și 00151 pentru pachetele lunare?” → „Da, aplică 00150 + 00151”, 11:02:26Z), from a cloud thread through the Management API `database/migrations` endpoint. Guards first checked the live md5 of the seven replaced functions. 00150 adds table `enrollment_monthly_packages` (one row per confirmed monthly payment: sessions, sessions_used, calendar month; RLS on, SELECT through the enrollment's own RLS, no client writes), `attendance_accounting.debit_monthly_package_id`, `bucharest_date(timestamptz)` and the service_role-only helpers `course_sessions_available`, `course_session_shortage`, `course_session_debit`, `course_session_credit`; replaces `valid_course_package_price_snapshot` (14th key `validMonth` for CALENDAR_MONTH), `course_quote_matches_offer` (current or next Bucharest month only), `save_course_packages` (accepts CALENDAR_MONTH) and `apply_enrollment_payment_result` (a monthly payment creates the package for its month and leaves the never-expiring balance alone). 00151 replaces `record_attendance_transaction`, `entrance_checkin` and `entrance_checkin_options`: a „Prezent” takes the valid package that expires first on the session's Bucharest date, then the never-expiring sessions; undo credits the same package; refusals NO_REMAINING_SESSIONS, PACKAGE_EXPIRED, PACKAGE_NOT_STARTED. No row changed; production had 0 course packages. Remote check: the md5 of the five changed functions equals an isolated database after both files; RLS on; authenticated has no EXECUTE on the debit helper and no INSERT on the table; anon cannot read it. Isolated SQL test `supabase/tests/course-monthly-packages.sql` in CI. Rollback (both at once, refuses while monthly packages or monthly payments exist): `/mnt/project-files/verificari/pachete-lunare-698/revenire-00150-00151.sql`, after redeploying the edge functions from master.
- `00152_course_day_packages.sql` — applied as `20261120134113` (`course_day_packages`) on 2026-11-20 for feature TT #699 (PR #470), after the owner approved it on a decision card („Aplic acum în producție migrația 00152 pentru pachetele care expiră după N zile?” → „Da, aplică 00152”, 13:40:26Z), from a cloud thread through the Management API `database/migrations` endpoint. The guard first checked the live md5 of the four replaced functions. Adds `course_packages.validity_days` (7–365, only for validity `DAYS`) and `enrollment_monthly_packages.validity` (`CALENDAR_MONTH` default, or `DAYS` with a period of 7–365 days); replaces `valid_course_package_price_snapshot` (14th key `validDays` for DAYS), `course_quote_matches_offer`, `save_course_packages` (one validity and one day count per course; refuses an old page that omits `validityDays` when the course already has DAYS packages) and `apply_enrollment_payment_result` (a DAYS payment creates a package from the Bucharest confirmation date to that date + N − 1). Attendance needs no change: 00151 already takes the valid package that expires first. No row changed. Remote check: the md5 of the four functions equals the reviewed source; constraints and columns present; RLS, policies and EXECUTE grants unchanged. Isolated SQL test `supabase/tests/course-day-packages.sql` in CI. Rollback (refuses while DAYS packages or DAYS payments exist; revert the web app and redeploy the edge functions from master first): `/mnt/project-files/verificari/expirare-zile/revenire-00152.sql`.
- `00153_offer_deletion.sql` — applied as `20261123170738` (`offer_deletion`) on 2026-11-23 from merged commit `4e197cc8` (PR #477) through the Supabase Management API. Course and activity DELETE use the existing staff management predicates. History triggers protect enrollments, attendance and competition registrations and podium history. Course announcements and ratings use `ON DELETE RESTRICT`. A private, RLS-enabled table records deleted camp IDs so stale forms cannot recreate them. Verified the ledger, four policies, five enabled triggers, both foreign keys and the camp table's RLS in production. The isolated offer-deletion and competition-deletion suites passed.
- `00154_attendance_opening_window.sql` — applied as `20261123170756` (`attendance_opening_window`) on 2026-11-23 from the same commit (PR #478). Manual attendance, staff QR and parent entrance QR open one hour before the scheduled start. Activities interpret the schedule in `Europe/Bucharest`. The migration checks the existing function sources before replacement. All four deployed SQL function source hashes matched the isolated test database. Edge Function `record-attendance` v19 is active with JWT verification enabled. Its downloaded source matched the merged code and an unauthenticated call returned HTTP 401. Public generated database types were identical before and after both migrations.
- `00156_revx_backup_enable_rls.sql` — applied as `20261124135858` (`revx_backup_enable_rls`) on 2026-11-24 through the Supabase Management API after the owner approved it. `public.revx_sol_state_backup_20261123` is a non-Motion backup table that had RLS disabled; RLS is now enabled with no policies, the row is kept, and anon REST calls return 0 rows on SELECT, 401 on INSERT and delete nothing. The same approval turned on Auth leaked-password protection (`password_hibp_enabled`); neither security advisor finding remains. The table exists only on the remote, so the committed file guards the statement with `to_regclass` and is a no-op on a fresh local database; the remote ran the unguarded statement.

### 00205 - Camp rules acceptance

New camp receipts preserve the accepted text and its SHA-256 alongside the file name, unique path and SHA-256 of the downloaded bytes. Historical receipts are unchanged. Replacing a file uses a new UUID even when the name stays the same. A digest cannot recover a deleted file. No binary archive is created. Evaluate retention with legal before launch. Coordinate the client, create-enrollment and migration rollout. Older clients presenting only the file for a dual offer must refresh and accept both.

### 00208 - Attendance receipts without children's names, kept 30 days

NOT applied remotely. Owner decision of 2026-12-18. `attendance_operations.result` now stores only `success`, `outcome` and, for the entrance code, `attendanceStatus` and `remainingSessions`. `record_attendance_transaction` and `entrance_checkin` read the child's name, course and session at request time, also for a repeated request, so the screens get the same answer. Old receipts lose `childName`, `childId`, `courseName`, `occurrenceId` and `startsAt`, and a CHECK keeps them out. A repeated scan after the child's code was regenerated is confirmed without a name ("Copil" on screen).

`payload_hash` stays: it refuses a request id reused for another child or session. It is an unsalted digest of identifiers, so treat it as pseudonymous; it goes with the row. `actor_id`, `request_id` and `created_at` stay for the same 30 days.

pg_cron job `attendance-operations-daily` (`20 22 * * *` UTC) runs `private.purge_attendance_operations()`. Attendance, `attendance_accounting` and session balances are untouched, and `attendance_accounting` is what prevents a second debit after the receipt is gone. The offline queue holds only scans: a late scan is a `duplicate` and never changes a later correction. A manual mark has no queue and a new id per tap; if a client did resend one after 30 days, it would count as a new mark, with at most one debit per session. The migration stops if either function differs from the reviewed source. Test: `pwsh -NoProfile -File supabase/tests/attendance-operations-retention/run.ps1`.

### 00207 - Feedback without the parent's name for assigned coaches

NOT applied remotely. Owner decision of 2026-12-18. `list_offer_feedback` returns `parent_name` only to the offer owner and ADMIN; an assigned course coach and an accepted camp coach get `NULL`, with the score, texts and averages unchanged. The SELECT policies of `feedback_rounds` and `feedback_answers` no longer admit those coaches, because the rows carry `parent_id`; the site reads feedback only through RPCs. Parents, owners and ADMIN keep their direct reads. The migration stops if the three functions differ from the reviewed source. The organizer page accepts a missing name in either release order. Test: `pwsh -NoProfile -File supabase/tests/camp-course-feedback/run.ps1`.

### 00222 - Offer capacity

Pending, local only. Courses, activities and camps refuse a changed total below the PENDING and ACTIVE enrollments, with the count in the Romanian message (23514, hint `capacity_below_enrolled`, details `{"enrolled": N}`). Unchanged totals pass, so offers already over the limit stay editable. `set_offer_free_spots` locks the offer row, the same lock `save_enrollment_batch` takes, and stores enrolled plus free. `check_offer_capacity` runs the same rule before a confirmation. Competitions have no capacity column. The site forms show the message at the seats field (`capacityRefusal`, #640). Apply before the `mcp` function that has `set_offer_free_spots`. It gives the same schema applied before or after 00233 and 00234.
