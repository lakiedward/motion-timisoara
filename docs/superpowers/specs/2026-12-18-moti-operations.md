# Moti offer operations

Internal only. No handler, flag, service key, model invocation or public MCP tool.
The execution service supplies a freshly verified ToolContext and owns durable, expiring,
single-use confirmation claims bound to actor, account, draft and version. Recheck the
snapshot immediately before executing. A digest is not authorization or an atomic SQL lock.
Do not enable until confirmation, concurrent mutation and uncertain result reconciliation
are integrated. Never retry a write automatically.

The UI supplies opaque file IDs. Only the server resolver can return bytes after matching
the authenticated actor, active account, purpose, target and explicit selection. Gallery
consent must come from the UI separately from model output. Never send bytes to Luna.
Use the caller's storage and DB policies. Keep the existing public MCP URL path separate.
Use distinct confirmations for replacement, gallery addition and PDF removal.

