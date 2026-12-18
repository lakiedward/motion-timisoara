# Luna proposal adapter (offline pilot)

No Edge entry point, default transport, environment lookup, persistence or
execution. The existing free guide has no dependency on this module.

## Server boundary

Inject `createSessionPlan(options)` as the handler plan dependency. It
constructs `createLunaPlan(options)` per verified COACH or CLUB request. Omit
`enabled` to disable. Never populate options from request JSON. Inject a test
sender in the pilot. The optional Responses transport requires a server key and
fetch implementation and is not wired to an endpoint.

The caller supplies only current-account user turns (up to twelve), a previous
editable draft, and the confirmed location from the same user and active
account. On account change discard all of them. Re-read references and
permissions before preparation. Never append extracted file contents, logs,
participant records or payment data. The local text filter is heuristic, not a
substitute for server data minimisation. It can reject proper names. Raw
document text, URLs and object IDs from structured draft fields are excluded
from the model input. History is accepted for compatibility and screened locally
but never serialized. With localDialogue enabled there is no provider or meter
call. Otherwise the synthetic sender receives only tool, intent, allowlisted
field names, and optionally validated capacity, RON minor units or deposit
percentage. Only fully recognized clauses are eligible. Multiple requests,
unclassified fragments and incomplete local selections stay local. Names,
places, preferences, role and free text are excluded. The provider cannot infer
exact prose or resolve missing local references. Numeric phrases can still be
misinterpreted. Provider activation requires separate privacy and quality
review.

`plan(input, meter)` returns a Romanian reply and optionally a single partial
`draft` or up to four independent `drafts`. The latter requires explicit
selection in the client. Use selectProposal(plan, index) on the trusted plan and
revalidate the returned copy. Never auto-select the first entry. args.intent
must be create without an ID or update with a selected UUID. An edit without a
target asks for selection. A draft cannot change intent. Prepare, display
effects, confirm and revalidate each separately. No proposal confers authority.

The pilot uses save_activity, save_camp and the server's save_course alias. The
catalog must map the latter to create_course or update_course after checking the
selected target. Only a subset of MCP fields is accepted. IDs and cover file
references must be selected outside the model. Patches retain omitted supported
fields. A single unassigned tariff can produce a preview but cannot supply age
ranges. Price changes require explicit amounts and currency in the current turn
(Romanian number format). The adapter does not validate all business rules.

## Usage

Inject createSessionPlan({enabled:true, send:mockSend, ...offlineMetering}) only
in simulations. The synthetic calculation weights output four times input,
reserves one input token per serialized UTF-8 byte plus 512 for framing and
includes all 4096 possible output tokens. Round up per 1000 weighted units.
These are test units, not a quoted price or a provider guarantee. Unknown usage
calls meter.settle(id, null, false). The handler must accept null before
integration. Known overruns retain the observed internal cost with success
false. No production tariff is configured. Scope the meter to the verified
payer, month, request and call index. Enforce budget and idempotency before
dispatch. One provider attempt per invocation. Each reservation has one
settlement attempt, including malformed output and timeout. Failed calls are
never billable, even when provider usage is known. Unknown usage requires
reconciliation outside this module. Never retry a failed settlement by calling
the model again. No Stripe integration.

## Offline verification

From the repository root with dependencies cached:

```sh
deno test --cached-only --node-modules-dir=none --no-lock supabase/functions/_shared/moti-agent
```

All examples use synthetic data. No network or environment permissions required.
