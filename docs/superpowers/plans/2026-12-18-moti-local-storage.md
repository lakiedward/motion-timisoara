# Local storage verification

1. Implement PrivateStore with actor-scoped queries and multipart intake.
2. Persist confirmations and simulate the destination with transactional SQLite.
3. Close and reopen between cover, gallery and PDF. Inject failure before commit
   and lose a response after commit. Replay concurrently and check the counts.
4. Deny foreign actors, stale targets and expired claims. Verify cleanup leaves
   saved files and fresh selections intact. Report boundaries for UI and SQL.
