# Moti file binding

Use a private, server-only selection store, independent of public offer buckets.
A verified UI upload chooses one purpose and destination. Existing offers must
belong to the active subject. For a new offer the target is its type and creation
slot, then the prepared version binds the exact draft. Never trust a client digest.
Recompute the digest before execution and require the execution service's one-use
claim. The service caches results before replay and does not retry uncertain writes.
No endpoint or persistent staging bucket is provisioned in this slice.
