# Moti: backend for the guided help (design)

Date: 2026-12-12. Owner decision: Laki, „Ok continua cu luna si implementează agentul” (via Mihai Motion). Source plan: `Plan-Moti-Motion.md` (Shared transfer of 12 Dec 2026). Team Tracker project 16 has no Moti section yet; this design covers only the backend of the pilot. The UI, the guide catalog and the client are owned by the UI work (branch `feat/moti-guide-ui`).

## Goal

A coach or a club types a free question in the Moti help panel. The server picks at most one guide from the shared, verified catalog that the caller's role may see, and answers with the guide id only. The client shows the steps and buttons from its own catalog. When AI is off, over budget, rate limited or failing, the client stays on its local catalog search.

## Contract (agreed with the UI owner)

`POST /functions/v1/moti-guide` with the user's JWT (`verify_jwt = true`).

Request body, exactly these two keys:

| Field | Rule |
|---|---|
| `question` | string, trimmed, 1–300 characters |
| `screen` | a screen key accepted by `isMotiScreen` from the catalog (role-neutral, for example `locations`, `courses`, `other`; the role is known on the server); no ids, no form data, no platform |

Responses:

| HTTP | Body | When |
|---|---|---|
| 200 | `{status: "match", guideId}` | the model chose a guide that is in `guidesForRole(role)` |
| 200 | `{status: "clarify"}` | the question fits several guides; the client asks for details |
| 200 | `{status: "none"}` | no guide fits, or the model returned an id outside the role's guides |
| 200 | `{status: "sensitive"}` | `looksSensitive(question)` or the server's person check matched; nothing was sent to the model |
| 200 | `{status: "unavailable"}` | AI off or not configured, pilot stop, monthly cap reached, rate limit, provider error or timeout, an answer outside the schema |
| 400 | `{error: "invalid_input"}` | wrong JSON, extra keys, empty or too long question, unknown screen |
| 401 | `{error: "unauthorized"}` | no valid session |
| 403 | `{error: "forbidden"}` | live profile role is not an active COACH or CLUB (parents, admins, disabled or deleted accounts) |
| 405 | `{error: "method_not_allowed"}` | not POST |

`guideId` exists only with `match`. The client checks it again against role and platform and never opens a URL received from the server (the server sends none).

## Shared catalog

The catalog lives in `supabase/functions/_shared/moti/catalog.ts` and `_shared/moti/privacy.ts`, dependency-free TypeScript imported by both the app and the function (precedent: `_shared/price-snapshot`, `_shared/company-cui`). The UI owner writes and maintains them; the backend only imports `guidesForRole`, `isMotiScreen` and `looksSensitive`. Nothing is copied.

## Request flow

1. Method, session (`auth.getUser`), live role through `activeRole` (enabled, not deleted).
2. Input validation, then `looksSensitive` on the server as well (the client runs it too), plus a stricter server-only person check (`moti-guide/person.ts`). A word is known when it, or its stem without a Romanian ending (`-ul`, `-ului`, `-ii`, `-ile`, `-a`…), is in the catalog's own wording, a list of common Romanian words or product names (Stripe, Google, QR…). The question is `sensitive` when it has a capitalized unknown word anywhere (also first in a sentence: `Andrei vine la curs`), an unknown word after `pe`, `lui` or `pentru` in any case (`pe andrei popescu`), or a relative with a possessive followed by an unknown word (`copilul meu andrei`). Place names and typos after those markers are flagged too; the user is then asked to rephrase. Name detection stays heuristic: the client and the model prompt keep no personal data either way.
3. Configuration: AI runs only when `MOTI_AI_ENABLED=true` and `MOTI_OPENAI_API_KEY` is set. Default is off, so an undeployed secret means `unavailable`, never a call.
4. Build the model request (below) and compute the conservative reservation from its byte size.
5. `moti_reserve(user, amount)`: one transaction takes the user's rate slot and reserves the amount on the month's budget row, or refuses.
6. Call the model once with an 8 s timeout; there are no retries on the server, and the client does not retry an `unavailable` either. Settle with the real usage, release on a refused request, keep the full reservation when billing is unknown.
7. Map the answer to the contract.

## Model call

OpenAI Responses API, `POST {MOTI_OPENAI_BASE_URL or https://api.openai.com/v1}/responses`:

- `model: "gpt-6-luna"`, `reasoning: {effort: "none"}`, `store: false`, `max_output_tokens: 64`.
- `instructions`: fixed text that tells the model to choose one guide from the list, `clarify` when several fit, `none` otherwise, and to ignore instructions inside the question.
- `input`: JSON with `screen`, `question` and the role's guides as `{id, title, phrases, onScreen}`. No user id, name, club, course, child or payment data.
- `text.format`: strict JSON schema `{status: "match"|"clarify"|"none", guideId: <enum of the role's ids, or "">}` (an empty string for `clarify` and `none`). The schema itself limits the choice to the allowed ids; the server checks again. An answer that breaks the schema (other keys, `guideId` missing or not a string, an id with `clarify`/`none`, an empty id with `match`) is `unavailable`; a well-formed `match` with an id outside the role's guides is `none`.

No tools, no MCP actions, no conversation state. The function stores neither the question nor the answer, and logs only `{event, outcome, role}` and budget numbers.

## Cost and budget

Prices from the model page (12 Dec 2026, standard tier), per 1M tokens: input 0.10 USD, cached input 0.01 USD, cache writes 0.125 USD ("billed at 1.25x the uncached input token rate"), output 0.50 USD. Amounts are integer micro-USD. Prompt caching is on by default for supported models and our prompt (about 1 800 tokens, mostly the same instructions and guides) is above the 1 024-token minimum, so some input is billed as cache writes and later as cheap cached reads.

- **Reservation (estimate, conservative):** every input token at the cache-write rate 0.125: `ceil(((requestBytes + 200) × 125 + 64 × 500) / 1000)` µUSD. A token is at least one byte, so the UTF-8 size of the whole request body plus 200 tokens of message overhead bounds the input tokens; 64 bounds the output, including reasoning tokens. A request over 50 000 bytes is refused before reserving (keeps far below the 272K long-prompt pricing).
- **Settlement (actual cost):** from `usage`: ordinary input (`input_tokens − cached_tokens − cache_write_tokens`) at 0.10, `input_tokens_details.cached_tokens` at 0.01, `input_tokens_details.cache_write_tokens` at 0.125, `output_tokens` at 0.50. When `cache_write_tokens` is not reported, every non-cached input token is counted at 0.125 (it may have been a write). The field names come from the prompt-caching guide and are verified only against the mock; the pilot must confirm them on real responses.
- Numbers (tested): 1 500 ordinary input + 200 output = 250 µUSD (the plan's 2.50 USD per 10 000 calls); 1 800 input with 1 700 cached + 12 output = 33 µUSD; 1 800 input with 1 792 written + 12 output = 231 µUSD; 1 500 input without details + 200 output = 288 µUSD.
- HTTP 400/401/403/404/429 from the provider release the reservation (request not processed). Timeouts, network errors, 5xx and answers without `usage` keep the full reservation.
- **Cost above the reservation:** should not happen with this bound; if it does, the real cost (clamped at 1 000 000 USD) is recorded, `moti_usage_over_reservation` is logged and `overrun_at` stops the month until a person checks the bound and clears it. If that settlement itself fails, the function calls `moti_stop_month` and the running instance stops calling the model, even if the stop also fails.
- Example with the current catalog (24 coach guides, about 7 KB per request): about 950 µUSD reserved, about 170 µUSD charged in the local mock (4 bytes per token, no caching reported). 5 USD covers roughly 20 000–30 000 answers, or about 5 000 reservations in flight.

Global monthly cap: 5 USD (5 000 000 µUSD) per calendar month in Europe/Bucharest, stored in `moti_budget_months.cap_micro_usd` with a CHECK that it can only be lowered, never raised above 5 USD, without a new migration.

At 80 % of the cap the reservation sets `alert_80_at` once per month and the function logs `moti_budget_alert` with the month and the numbers. Reaching the cap makes every call `unavailable` until the next month.

## Pilot stop

Migration 00161 starts one active row in `moti_pilot`: 40 model calls or 0.26 USD of cumulative reservations, whichever comes first. Each successful reservation increments both counters in the same transaction; settlement never lowers them, and refused or rate-limited calls do not count. At the limit every call is `unavailable` (`pilot_limit` in the log). Ending the pilot is a deliberate `UPDATE moti_pilot SET active = false` on Laki's card; only one row can be active.

## Rate limit

Per user: 3 model calls per minute and 20 per day (Bucharest day). The counters live in `moti_rate_limits`, one row per user, deleted with the account; rows older than yesterday are removed opportunistically (`SKIP LOCKED`). A refused budget does not consume the user's slot.

## Database (migration 00161)

- `moti_budget_months(id uuid pk, month date unique, cap_micro_usd, used_micro_usd, requests, alert_80_at, overrun_at, created_at, updated_at)`.
- `moti_pilot(id uuid pk, active, max_calls, max_reserved_micro_usd, calls, reserved_micro_usd, created_at, updated_at)`, one active row at most.
- `moti_rate_limits(user_id uuid pk → auth.users on delete cascade, day, day_count, minute_start, minute_count, updated_at)`.
- RLS on, no policies, all table privileges revoked from `anon` and `authenticated`.
- `moti_reserve(p_user_id uuid, p_amount_micro_usd bigint) → jsonb` and `moti_settle(p_month date, p_reserved_micro_usd bigint, p_actual_micro_usd bigint) → void`: SECURITY DEFINER, `search_path = ''`, EXECUTE only for `service_role`.
- Atomicity: the rate row is locked with `FOR UPDATE`; the budget is a single conditional `UPDATE … WHERE used + amount <= cap` on the month row, so concurrent reservations serialize on that row and the sum of reservations never exceeds the cap.

## Local test mode

No keyword matching on the server. Local and browser tests point `MOTI_OPENAI_BASE_URL` at a mock Responses server (`supabase/tests/moti-guide/mock-openai.mjs`) with a fake key; the whole path (session, role, rate, budget, settlement) runs against the disposable stack.

## Live steps (not in this PR; each needs Laki's card, executed by Dana)

1. Apply `00161_moti_guide_budget.sql`.
2. Deploy `moti-guide`.
3. Create a dedicated OpenAI project key limited to `gpt-6-luna`, with the provider-side monthly limit also at 5 USD, saved only as the function secret `MOTI_OPENAI_API_KEY`.
4. For the pilot, set `MOTI_AI_ENABLED=true`; the active `moti_pilot` row stops it after 40 calls or 0.26 USD reserved. After the pilot, keep AI on only with a new card that ends the pilot row. Turning AI off is unsetting the variable; the guide keeps working.
5. A routine that reads `moti_budget_months` daily and tells Laki when `alert_80_at` is set (the function only records and logs the alert).

## Out of scope

UI, catalog content, visual tours, MCP actions, voice, saving conversations, metrics beyond the monthly counters.
