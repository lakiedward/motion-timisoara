# Moti backend: implementation plan

Design: [2026-12-12-moti-guide-backend.md](../specs/2026-12-12-moti-guide-backend.md). Branch `feat/moti-guide-backend` from `origin/master` 588f3baf, own worktree. Local only: no real key, no provider calls, no live writes, no merge or publish.

1. **Migration** `supabase/migrations/00161_moti_guide_budget.sql`: the two tables, RLS, revoked grants, `moti_reserve`, `moti_settle`. Ledger paragraph in `supabase/migrations/README.md` (not applied remotely).
2. **SQL test** `supabase/tests/moti-guide-budget.sql` with runner `run-moti-guide-budget.ps1` (isolated PostgreSQL container): grants, per-minute and per-day limits, cap refusal, 80 % alert once, settlement, refused budget keeps the rate slot free, 40 parallel `psql` reservations never exceed the cap. Wire it into `app-ci.yml`.
3. **Edge function** `supabase/functions/moti-guide/`:
   - `model.ts`: request body, reservation and usage cost, provider call with timeout and billing classification, answer parsing;
   - `handler.ts`: the flow with injected dependencies (session, role, catalog, privacy, config, reserve, settle, fetch, log);
   - `index.ts`: real dependencies (`_shared/supabase.ts`, `_shared/moti/*`);
   - `[functions.moti-guide] verify_jwt = true` in `supabase/config.toml`.
4. **Contract tests** `supabase/functions/moti-guide/contract.test.ts` (Deno): every HTTP status, role gate, input rules, sensitive text never reaches the model, off by default, cap and rate map to `unavailable`, settlement on usage, release on 4xx, kept reservation on timeout and 5xx, ids outside the role become `none`, request body carries no identifiers. Wire `deno check` and the test into `backend-contracts.yml`.
5. **Types**: add the tables and the two functions to `motiontimisoaraApp/src/lib/database.types.ts`.
6. **Local end-to-end** on the disposable stack: apply 00161, run the function with a mock Responses server (`supabase/tests/moti-guide/mock-openai.mjs`), check COACH/CLUB/PARENT/ADMIN, the cap under 30 concurrent requests, and provider failure. Record the evidence in the PR.
7. **Catalog**: cherry-pick the UI owner's catalog commit from `feat/moti-guide-ui`; no copy. Until then the handler is tested with fixtures.
8. Checks: Deno check and tests, SQL runner, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`. PR to `master`, review by Remus, QA by Tudor.
