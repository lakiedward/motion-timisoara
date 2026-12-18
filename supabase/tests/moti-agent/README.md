# Offline offer transactions

Run `./supabase/tests/moti-agent/run.ps1 -Deno deno` from the repository with
Docker, PowerShell 7, tar, Git and cached Deno dependencies. Fetch
`codex/feat-moti-operations` and `codex/feat-feature-20261218-moti-luna`
first. integration.ps1 overlays the pinned commits in a temporary directory.
Add `-WithPendingTerms` to include the pending 00206 and 00207 from
91d3d92a while they are absent from this branch.

The runner creates a networkless database, replays migrations, tests grants,
confirmation races, budget races and late reporting. It then installs local.sql
only in this disposable database. Each call opens a new psql connection.
Synthetic sessions stand in for authentication. The local driver sets the
authenticated role for offer writes and reads. Its privileged receipt and
fixture access must never be exposed as an endpoint.

The real planner receives synthetic Responses data. A local file fixture
stands in for storage. MCP validates create payloads and routes course and
activity edits. The SQL adapter supports CLUB camps, COACH courses and
single-day activities for either role in RON. Camp and course edits only
rename. Activity edits accept name, activityDate, startTime, endTime,
locationId, capacity (null means unlimited) and price in minor units.
Use endTime to adjust duration. Open enrollments block price or location
changes and set a lower bound on capacity. This isolated adapter locks
the enrollment table during the update to prevent concurrent inserts.
A production implementation would need a narrower shared locking protocol.

The pinned planner handles a local price correction and cancellation.
A new plan or prepared replacement cancels outstanding ready tokens for
the actor and payer in all tabs. An explicit cancel remains idempotent.
Drafts with pending fields cannot be prepared. It uses save_camp_offer and the shared course
schedule generator. No package changes, real uploads, PDF or gallery writes.
The edit revision covers the target row and ownership, not unrelated child
records. Creation also locks selected sport and location rows where relevant.

Confirmation locks the stored preview, checks the revision and commits the
offer with a partial receipt. Retry after a lost response retrieves the same
receipt. Verification reads the saved offer under the caller role in a new
transaction. A failed verification can only repeat that read. A new
confirmation token is a new operation.

Synthetic budget units use the planner's offlineMetering. The ledger records
observed cost even on failure. Only successful calls count against user usage,
capped at the reservation. Billing stays at zero. The separate monthly
internal_limit covers all actual costs and unresolved maximums. It returns
PROTECTION_LIMIT independently of customer budget and warning flags. Unknown usage holds the reservation until reconciliation or
plan expiry (10 minutes). After release, late amounts are internal only.
An operator reconciliation job and actual pricing are outside this pilot.
The Edge entry point does not load this driver or a paid transport.
