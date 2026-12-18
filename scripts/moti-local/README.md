# Moti private storage pilot

Run from the repository root with Deno 2.9.9 on Windows and cached dependencies.

```powershell
deno test --cached-only --no-lock --node-modules-dir=none --allow-read="$env:TEMP" --allow-write="$env:TEMP" scripts/moti-local/
```

The tests use only synthetic data. Each database is a new temporary file and is
deleted at test end. Never point openLocal at a shared file or a real account.
The host controls filesystem permissions. SQLite is not encrypted here.
No listener, deployment, external call or browser session is created.

## Integration boundary

Pass a trusted session resolver to selectionRoute. Never derive the actor from
form fields. The local adapter consumes a multipart POST containing accountId,
table, purpose and file. Send a stable UUID requestId per selection for safe
retries. Send id for an existing destination. Omit it only for a new hero.
Reject missing gallery consent. File IDs are minted on the server.

Map the chat selection in order:

1. Submit photos[0].file as hero. Keep the returned fileId as heroFileId for
   the create proposal. Prepare and independently confirm the offer.
2. Use the receipt id for photos[1..] as gallery after explicit consent.
   Send consent=true on both selection and proposal. Confirm each operation.
3. Submit the PDF as rules for that same id. Confirm set_rules_file.
4. Save each confirmationId until the receipt is received. On a lost response
   retry that identifier. A different confirmation cannot reuse the same ticket.
   The pilot allows one initial PDF and one cover. Replacement is out of scope.

The local lifetime of a selection is 15 minutes. A proposal expires after
five minutes or at selection expiry, whichever comes first. The harness
calls purgeExpired explicitly. It removes pending previews and expired staging
bytes. Saved bytes, the original offer and successful receipts survive cleanup.
Reopen with a fresh authenticated context and the same private database.

## Evidence boundary

Actual SQLite writes include selection metadata, BLOBs, the normalized proposal,
the local offer ID, saved files and receipts. The test closes connections, opens
new sessions, uses two connections for competing confirms and injects SQL
failures before writing receipts. It compares all three saved files byte for byte.

Authentication and reads of Motion tables are synthetic. The SQLite destination
models a single transactional store. It does not exercise production storage
policies, the PostgreSQL claim service, an HTTP server or the chat UI.
Do not connect this harness to an Edge deployment.
