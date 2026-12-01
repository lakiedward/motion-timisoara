# Agent workflows

Read this document only for the workflow being performed. Shared rules are in [AGENTS.md](../AGENTS.md); dated product decisions are in [project-decisions.md](project-decisions.md). Commands are relative to the repository root unless explicitly stated otherwise.

## Environment and Supabase

The app uses `motiontimisoaraApp/.env`. Preserve an existing file. The required client variables are `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; `VITE_STRIPE_PUBLISHABLE_KEY` is optional. `VITE_CARTO_BASEMAP_API_KEY` is an optional basemap credential: missing configuration falls back to OpenStreetMap. Never print environment-file contents to inspect configuration; inspect variable names/presence instead.

Edge Functions receive `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` through Supabase. Payment configuration uses `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET` and optional `FRONTEND_URL` (Stripe Connect returns to the calling origin when it is motionromania.ro, a Netlify deploy preview or localhost; otherwise to `FRONTEND_URL`, defaulting to https://motionromania.ro). These are server configuration, not client environment values. Deployment/function status does not prove that the secrets are configured or correct.

For authorized product backend work:

| Purpose | Command |
|---|---|
| Link the intended product project | `npx supabase link --project-ref ehdzafadshbaaghzdzdo` |
| Compare local/remote migration state | `npx supabase migration list` |
| Inspect deployed functions | `npx supabase functions list` |
| Prepare a disposable Supabase project | `npm run supabase:prepare-local -- /path/to/new-workdir` |
| Start the disposable project with Docker | `npx --yes supabase@2.122.1 start --workdir /path/to/new-workdir` |
| Serve Edge Functions from the same project | `npx --yes supabase@2.122.1 functions serve --workdir /path/to/new-workdir` |

Read `supabase/migrations/README.md` and current tracked files before adding a migration. Use the next available numeric prefix, preserving the existing filename convention. Do not edit applied migrations. Regenerate app database types through the connected Supabase type-generation tool or the verified Supabase CLI, without inventing an `npm run db:types` script. Keep the generated output complete; do not hand-edit generated declarations to satisfy a line limit.

For a local backend, the client URL is `http://127.0.0.1:54321`. Running services requires Docker and a deliberate local environment; it is not necessary for Vitest. Do not run a database reset or apply/deploy changes simply to validate a documentation edit. Remote product writes require task authorization; tracker DDL has its separate explicit authorization boundary.

Run the prepare command before bootstrapping from a clean checkout. It reconstructs the three CRLF function bodies verified by the historical migration guards and writes them only to the disposable copy. The local project uses the standard Supabase ports. Keep the workdir for `status` and `stop` as well.

If the Edge runtime reaches dependency hosts through a TLS-inspecting proxy on Linux, set `MOTION_SUPABASE_CA_CERT` to the trusted PEM bundle before preparing. Codex Cloud supplies `CODEX_PROXY_CERT` automatically. The runtime adds those roots to its Mozilla store and continues to verify TLS. When a proxy is configured in the default Linux Docker context, the prepare command also creates a private `.docker` directory inside the workdir. Run `start` or `functions serve` with `DOCKER_CONFIG=/path/to/new-workdir/.docker` so Edge calls to the local Kong gateway bypass the proxy. With a custom Docker context, add `kong` to that context's proxy exclusions.

In Codex Cloud, the Auth and Storage container health probes can send their localhost requests through the proxy and report HTTP 403. When the probe logs show this, add `--ignore-health-check` to the local start command and confirm that the relevant API requests succeed through the local gateway before testing the app.

## Application, browser and native verification

The interactive development preview is `http://127.0.0.1:3017` (`motion-react`). If occupied, inspect its owner/process before starting another instance; do not terminate an unrelated session. A temporary validation port may be used and must be recorded. Application commands run inside `motiontimisoaraApp/`.

`npm test -- src/api/geocoding.test.ts` runs one actual test file. `npm test` runs the full Vitest suite; `npm test -- --maxWorkers=4` is an available bounded fallback for worker pressure, not a way to skip assertions. `npm run test:watch` is interactive. `npm run format` rewrites all matching app sources; restrict formatting to the task's files instead of creating unrelated changes.

Use the [end-to-end browser checks](#end-to-end-browser-checks) for user journeys.

For enrollment/payment/attendance/live-location backend changes, choose the relevant Deno contract tests and isolated SQL runner from `.github/workflows/app-ci.yml`, `.github/workflows/backend-contracts.yml` and `supabase/tests/`. Examples:

- `npx --yes deno test --no-lock supabase/functions/enrollment-contract.test.ts`
- `npx --yes deno test --no-lock supabase/functions/record-attendance-contract.test.ts`
- `pwsh -NoProfile -File supabase/tests/run-camp-child-pricing.ps1`
- `pwsh -NoProfile -File supabase/tests/run-transactional-attendance.ps1`

SQL runners create/remove their own isolated Docker containers; they do not authorize product database writes. Match coverage to the changed contract and preserve real clocks except where a test deliberately freezes Date. Consult the current CI path filters: root documentation changes do not trigger the App CI and Backend Contracts workflows.

`npm run cap:sync` builds and updates native projects; inspect Git status immediately afterwards, including after interruption. `npm run android` also opens Android Studio. Do not run either just to validate documentation. CI contains Android and unsigned iOS simulator builds; passing them proves compilation/synthetic contracts, not a physical device's camera, keyboard, push, payments or background location. For native verification record runtime/device, tested SHA, app/build configuration and relevant screenshots/video/logs.

## End-to-end browser checks

Start the local app on port 3017 and use the shared browser for user journeys. When the user wants to watch, open the application on the shared desktop and perform the steps in the visible window. Use product QA accounts for read-only checks and a disposable Supabase stack with synthetic data for mutations.

- Public: follow navigation into a filtered catalog and an offer detail. Exercise the map, mobile menu, contact validation, and sign-up and recovery pages.
- Parent: sign in, manage a child profile and QR code, enroll in an offer, then confirm the enrollment, payment status, attendance, and announcements on the parent account.
- Coach and club: create and edit offers and locations, publish an announcement, confirm a cash payment, and verify attendance and location sharing from the parent account. Use the role's own browser session for each handoff.
- Admin: verify user and club administration, catalog management, reports and settings. Confirm changes with a fresh read from the affected role.
- Native: verify device features in Android or iOS, including permissions, camera, push, deep links, and background location where applicable.

Record the app revision, environment, role, steps, expected result and observed result for each journey. Record any dependency, missing fixture or device that prevents a step from being verified. Use the test scope given by the user for external integrations.

## UI inventory and design

Use live project 16 UI Coverage, codebase `motion-react`. A `planned` row does not mean its section is implemented. Read the actual purpose, design source and neighboring code; show the skeleton before criteria creation. Existing specs provide context rather than replacing current accepted scope.

Use the installed plugin's `skills/references/ui-inventory-sync.md` and audit contract for incremental synchronization after merge. Copy existing stable keys exactly; do not reconstruct them or relabel the codebase to `app`. Shared header/footer/navigation live on their layout hub rather than duplicated on every page. Page aggregate rows intentionally have no page-wide criteria: their child section rows hold those criteria.

Criterion text starts with `DE PASTRAT —`, `DE REPARAT —` or `STARE NEVERIFICATĂ ÎN SESIUNE —` and ends with `Verificare: …`. Kinds are `visual`, `functional`, `state` or `a11y`. Keep deliberately unexercised states explicit. Changing code references or recording evidence never authorizes changing the human's verdict or acceptance timestamps.

The audit fingerprint hashes bytes. With `core.autocrlf=true`, authored LF and checked-out CRLF files can differ for the same commit. Compute the recorded inventory fingerprint from the merged checkout in the state the next audit will inspect. Do not write a human verdict fingerprint to conceal staleness.

The generated `motiontimisoaraApp/docs/ui-conventions.md` records measured tokens/primitives/drift. `src/index.css` remains the source; a proposed `src/styles/tokens.css` or `docs/design-system.md` is not adopted merely by documentation. `SectionHeader` is not a shared `Section` wrapper. Reuse canonical Button/Input/Label/Card/Sheet/Dropdown/Sonner/Skeleton components and public CTA classes. Preserve Inter/Manrope, Lucide/currentColor, semantic foreground pairs and WCAG AA contrast. Data lists need distinct loading, error/retry and empty states.

Review new source for comments, file/folder limits, duplication, unused code, tokens, primitives, exact section identity and overlay/focus behavior. The adoption gaps are explicit: `check:rules`, duplication tooling, dedicated token/catalog migration and systematic Section/DOM mapping are not installed by this document. The former byte-identical CLAUDE/AGENTS mirror is retired; any future instruction check must verify the import/shared contract instead.

## Audit accounts and credential reuse

| Role | Email | Expected destination |
|---|---|---|
| PARENT | `uiaudit.parent@motiontimisoara.test` | `/account` |
| COACH | `uiaudit.coach@motiontimisoara.test` | `/coach` |
| CLUB | `uiaudit.club@motiontimisoara.test` | `/club` |
| ADMIN | `uiaudit.admin@motiontimisoara.test` | `/admin` |

Recorded fixtures include `Copil Audit`, a coach profile and `Club Audit Motion`; verify their live state before using them. These accounts are read-mostly. Saved access does not authorize fixture creation/removal, destructive admin operations, payments or messages.

On the owner's Windows computer, read `C:/Users/lakie/.codex/tools/motion-test-access/README.md` before loading credentials. The reusable store is `%LOCALAPPDATA%/AlkiStudio/test-accounts/motiontimisoara.json`, protected by current-user DPAPI and an owner-only ACL. Import `MotionTestAccess.psm1` from the helper directory; `Get-MotionTestAccessStatus` reports role metadata without printing a password.

The helper permits local HTTP previews with `motion-local-ui-login`, and only `https://motiontimisoara-demo.netlify.app` with `motion-demo-ui-login`. Each handshake must name the actual login origin. Do not broaden the allowlist. Use the README's private child-process pattern to load credentials into browser-control memory and fill the visible login form. Never execute the exporter through a tool terminal, forward stdout/stderr to logs/output, or pass secrets in command arguments/environment files. Clear temporary references after filling and verify the live profile role and destination.

Reuse ready saved passwords for already-authorized login without asking the owner again. If unavailable/rejected, the owner can enter the current password using `Set-TestAccounts.ps1` and its masked local prompt. Password resets, account creation and role changes require their own authorization. A shared password was previously committed and removed: treat it as compromised and never recover it from history. Personal `CLAUDE.local.md` is ignored; it is not a password store.

## QA accounts for cloud and Remote Control sessions

| Role | Email | Expected destination |
|---|---|---|
| ADMIN | `laki.admin@motiontimisoara.test` | `/admin` |
| CLUB | `uiaudit.club@gmail.com` | `/club` |
| COACH | `laki.antrenor@motiontimisoara.test` | `/coach` |
| PARENT | `spec.parent.mt@gmail.com` | `/account` |

These are existing product accounts chosen by the owner (the CLUB one is also a DPAPI audit account above). Each account has its own email and password, kept only in the session environment: `MT_TEST_<ROLE>_EMAIL` and `MT_TEST_<ROLE>_PASSWORD` for each of ADMIN, CLUB, COACH and PARENT, set in the project's cloud environment variables or in the PC's ignored `.env.local`. The table lists the accounts authorized for this workflow. The app also needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and the cloud network policy must allow the product Supabase host.

Start the local app preview, open `/login` in the browser, and use the enabled test account for the role under test. Confirm the signed-in role and its expected destination. Previews connected to the product Supabase are read-mostly. Use a disposable local stack for account creation, sign-out, payment confirmation, and flows that send messages.

## Publishing to production

Netlify builds two branches of site `motiontimisoara`: `master` as the branch deploy https://master--motiontimisoara.netlify.app and `production` as the public domain (motionromania.ro once connected). Both use the product Supabase, so data written on the branch deploy is real. Branch deploys and deploy previews are not metered; each production deploy costs credits, so several merged changes go out together.

1. Merge the PR into `master` after CI is green, then verify the change on the `master` branch deploy at the merged SHA. Team Tracker delivery evidence, AI test plans, "Marchează livrat" and Fixed/Gata are recorded there on that SHA; they do not wait for a publish.
2. When the owner approves a publish, fast-forward `production` to a verified `master` SHA: `git fetch origin master production`, `git merge-base --is-ancestor origin/production <sha>`, then `git push origin <sha>:refs/heads/production`. Never commit directly to `production` or force-push it.
3. Confirm the Netlify production deploy for that SHA is live, then verify on the public domain.

Stripe Connect return URLs accept motionromania.ro and deploy previews; on the `master` branch deploy they fall back to `FRONTEND_URL`.

## Browser troubleshooting

- **Toasts:** `RootLayout.tsx` mounts the shared Toaster once. Sonner may render no toaster node when idle. Observe `[data-sonner-toast]` during its lifetime (for example a MutationObserver capturing text); a late one-shot query does not prove feedback is missing.
- **Coach signup fixtures:** `register-coach` checks expiration/use limits server-side. Authorized code rows need a real `created_by_admin_id`. Successful signup writes `used_by_user_id`, an FK to `profiles`; during consented cleanup, remove the test code or clear its reference before removing the created auth user. A missing Stripe configuration may leave the account ID null while signup succeeds.
- **Leaflet CSS:** unlayered Leaflet CSS wins over layered Tailwind utilities. Use the existing unlayered `src/features/public/map-popup.css` or `src/components/location-picker.css` for overrides; check real stacking/overlays in-browser.
- **Map tests:** send drag `mousemove` to `.leaflet-container`, not `document`. jsdom cannot lay out Leaflet; mock react-leaflet at the module boundary and prove real map behavior in-browser.
- **Forced errors:** supabase-js resolves fetch at call time. Scope any injected fetch rejection narrowly, restore it afterwards, and reload/use a fresh tab before recording a clean console. SPA navigation retains patches; full reload removes them. API rejection tests complement, rather than replace, browser error-state proof.
- **Forms:** use `useWatch({ control, name })` rather than `watch()` to avoid the React Compiler incompatible-library warning; check lint output even if successful.
- **Routes:** a protected registered route may redirect to `/login` anonymously or `/` for a role mismatch; compare with a deliberately bogus path showing 404. Route registration alone does not prove protected functionality.
- **Backend failures:** inspect auth session/profile/role, RLS/caller identity for 403/empty data, and actual deployed functions/logs/configuration for CORS/Stripe failures. An undeployed function can fail preflight. Inspect current failing CI jobs instead of assuming an old failure persists.
