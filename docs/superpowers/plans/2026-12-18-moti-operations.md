# Offline adapter slice

1. Compare organizer API entries with the MCP registry and mark remaining gaps.
2. Expose a closed catalog and validate with existing offer schemas. Reuse offer handlers.
3. Bind state, file digest and role to the proposal. Exercise synthetic RLS refusals,
   changed data and explicit destructive actions. Keep transport and billing disconnected.
4. Review with Remus, then test with Tudor. Integrate the server confirmation gate separately.
