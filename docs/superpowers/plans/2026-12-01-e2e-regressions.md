# End-to-end regression fixes

1. Repair and test the announcement, navigation and signup flows.
2. Make the date-sensitive tests deterministic and rerun the application checks.
3. Replay the migration history in an isolated Supabase stack and verify an Edge function through the local gateway with TLS verification enabled.
4. Repeat the affected browser flows against the isolated stack. Exclude live card payments.
