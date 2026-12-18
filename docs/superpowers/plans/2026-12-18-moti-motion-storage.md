# Motion Storage integration
1. Add a private bucket fixture and reuse the multipart contract.
2. Compose the authenticated session and confirmation journal with the existing Motion operations.
3. Exercise real local Auth, Storage, RLS and Postgres with synthetic uploads, a fresh session and repeated confirmations. Keep the pilot disabled.
