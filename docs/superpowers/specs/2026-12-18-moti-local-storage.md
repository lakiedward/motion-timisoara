# Private file persistence experiment

Run a local-only Deno harness outside the Edge tree. Use SQLite in a private
temporary directory to persist scoped selections, proposals, file bytes and
receipts between connections. The verified session must come from the caller
of the adapter. The file intake route cannot choose a user, club, path or hash.

Reuse the shared validator and proposal preparation. A synthetic destination
commits an offer, attachment and receipt in one transaction. Recheck the staged
bytes and parent revision under the lock. A lost response reads the receipt.
A rollback leaves a retryable selection. Expiry removes only staging data.
This proves local behavior without attempting a distributed transaction with
Supabase Storage. No model, payment or deployment path.
