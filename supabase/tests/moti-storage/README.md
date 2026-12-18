# Local Motion Storage pilot

No entry point is mounted. No deployment, public migration, provider call or model is required. The fixture uses disposable data and a server-only HMAC-SHA256 key generated in memory. Keep the same key across requests. A server restart with a new key invalidates pending selections.

## Contracts

- Inject the verified Motion session, with the caller's Supabase client, payer and server-only mediaState callback, into createMediaHandler. Disabled requests return 404. The demo calls handlers directly using Request and Response.
- POST /moti-agent/files takes multipart accountId, requestId (stable UUID recommended), table, purpose, file and existing offer id. Omit id on a new hero. Send consent=true only for gallery after the organizer explicitly confirms written permission for each child. Reuse a requestId only for an identical upload. The response includes fileId, sha256 and expiresAt (milliseconds).
- For offers, use motionStorage(session, key).ctx in the normal prepare and execute operations, with heroFileId. The local harness uses the operations path of createHandler from 033bc62a. It does not use atomicOffers.
- POST /moti-agent/media takes accountId, requestId and action. Prepare one draft per add_gallery_photo or set_rules_file with kind, saved id, fileId and consent=true for photos. Confirm or cancel using confirmationId. Keep the same confirmationId after an uncertain response. Never send media tokens to the offer confirmation route.
- The journal fixture wraps moti_agent_state. Keep it inaccessible to public clients. The harness uses local psql for synthetic setup and trusted journal operations only. Storage, offer reads and writes, gallery RPC and PDF metadata use the signed-in client.
- Staging has a signed header followed by raw bytes. Only the private bucket is purged, in batches of up to 100 per account. Run purge explicitly. A server cleanup policy for inactive accounts, stable key provisioning and a common dispatcher separating offer and media confirmations are required before rollout.

## Reproduce in a disposable environment

1. Start from an LF checkout of the pilot. Use scripts/prepare-local-supabase.mjs in a new directory with CLI 2.122.1. Preserve its special line endings in 00072 and 00073. In the copy only, set project_id to matei-files1812 and ports 5432x to 5732x. Use only a free project name and free ports. Never attach to a running project. Exclude realtime, imgproxy, mailpit, postgres-meta, studio, edge-runtime, logflare, vector and supavisor. Disable cron.launch_active_jobs on this disposable database and reload settings before exercising it.
2. Apply supabase/migrations/00208_moti_agent.sql from 033bc62ad1ce7c5a62428200b2c9da0ece70a7a5, then bucket.sql and journal.sql from this folder to supabase_db_matei-files1812 only. Copy moti-agent/handler.ts and contract.ts from the same commit to an isolated local directory. Supply the handler file URL as the only argument. Bind LOCAL_ANON from the disposable CLI status in memory, without logging keys.
3. Run Deno with cached dependencies, --no-lock --node-modules-dir=none --allow-env=LOCAL_ANON --allow-net=127.0.0.1:57321 --allow-run=docker and read access only to the extracted handler directory. Run supabase/tests/moti-storage/integration.ts from the repository root.
4. Verify three success lines (coach course, club camp and coach camp). Stop only this disposable project without backup.

The probe uses a tiny PNG and PDF signature fixture. It checks bytes, not rendering. It moves the temporary object timestamps and confirmation expiry forward in age, and simulates loss of a receipt response after commit. Real local Auth, Postgres and Storage persist across sign-ins. Storage and database changes do not share one transaction. A crash before a receipt is committed requires reconciliation, never automatic re-execution. No chat UI, scheduled cleanup, production Edge runtime or live service is exercised.
