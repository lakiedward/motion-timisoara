# Moti: unconfirmed calls block every instance (design)

Date: 2026-12-12. Follow-up to [2026-12-12-moti-guide-backend.md](2026-12-12-moti-guide-backend.md), required by Mihai Motion before general activation (PR #496 at ff91e937 is accepted only for the controlled pilot). Local branch `feat/moti-unconfirmed-calls`, migration 00162.

## Problem

In ff91e937 the stop after a cost above the reservation depends on a write after the model call (`moti_settle`, then `moti_stop_month`). When both writes fail, only the instance's memory knows; the local Edge runtime serves each request in a fresh worker, so the next request reached the model (Remus, probe 11).

## Approach

The state of a call is written before the call, in the same transaction as its reservation, and a missing confirmation is never read as success:

1. `moti_reserve` inserts a `moti_calls` row in state `pending` together with the reservation, the pilot counters and the rate slot, and returns its `callId`.
2. At most one call may be pending at any time (unique partial index plus a check under a transaction advisory lock). Another request is refused with `busy` (a call is in flight) or `unconfirmed` (a pending call older than 30 s; the model timeout is 8 s). Both answer `unavailable`, so the client stays on the local guide.
3. After the model call the function resolves the row with one write:
   - `moti_settle(callId, actual)`: real cost (0 when the provider refused the request). The reserved amount is read from the row, and a repeated settlement returns false and counts nothing. A cost above the reservation sets `overrun_at`, as before.
   - `moti_keep_call(callId)`: unknown cost bounded by the reservation (timeout, network error, 5xx, answer without `usage`). The whole reservation stays counted and the next call goes on at once, so a normal timeout never blocks.
4. If that write fails, the row stays `pending` and blocks every instance immediately, without any time window. `moti_stop_month` and the in-memory stop from ff91e937 stay as extra barriers.
5. Controlled reconciliation: `moti_reconcile_call(callId, actual)` is run by a person, as a live step on Laki's card, after reading the provider's usage for that call. It refuses calls younger than 30 s (possibly still in flight). It records the real cost and frees the gate; a cost above the reservation still sets `overrun_at`, which the person clears separately.

## Tradeoff

The limit is global: one model call in flight across all accounts, roles and instances, not one per account. Simultaneous questions are expected and are not ruled out by the average volume (two coaches at the same moment, peaks after a club message). The second request does not wait and does not fail: it answers `unavailable` at once, the client shows the local guide, and the next question after the first call ends goes to the model again. Raising the limit would reopen the window that this change closes: an in-flight call and an abandoned one look the same until their deadline.

`moti_calls` holds no user id or text: month, amounts, state and times. Resolved rows older than 100 days are deleted opportunistically.

## Evidence required

- Isolated SQL (`supabase/tests/run-moti-unconfirmed-calls.ps1`): grants, gate, idempotent settlement, keep, reconciliation, overrun, cap and pilot with the gate, 40 parallel reservations (1 ok, 39 busy) and 100 parallel reserve+settle cycles with exact accounting.
- Deno contract: keep on unknown outcomes, busy/unconfirmed as `unavailable`.
- Kong on the local stack: probe 11 (both writes fail), with the very next request on a new worker answered locally and no model call; then recovery by reconciliation; a normal timeout followed at once by a successful call.
- Two accounts at once (coach and club): while the coach's call is in flight, the club's request gets `unavailable` and the model is not called; right after the first call ends the club gets an AI answer (2 model calls in total). The local `functions serve` queues requests to the same function, so this check sends the second account to a copy of the same function under another name (`moti-guide-b`), which behaves as a second instance on the same database. The mock model holds `mock-wait` questions for 5 s.

## Live steps (each on Laki's card, by Dana)

Order, with `MOTI_AI_ENABLED` still off:

1. 00161 (from #496) must already be applied.
2. Apply 00162. It replaces `moti_reserve` and changes `moti_settle` to `(p_call_id uuid, p_actual_micro_usd bigint)`; the #496 function is not compatible with it.
3. Deploy `moti-guide` from this branch right after 00162, before any AI traffic.
4. Only then turn AI on for the pilot.

Add to the runbook how to reconcile an `unconfirmed` call (read the usage in the provider dashboard, then `select public.moti_reconcile_call('<id>', <micro-usd>)`).
