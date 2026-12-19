BEGIN;
SET LOCAL session_replication_role = replica;
WITH event AS (
    INSERT INTO private.push_events(source_type, source_id) VALUES ('course', gen_random_uuid()) RETURNING id
)
INSERT INTO private.push_deliveries(event_id, user_id, binding_id, state, lease_id, lease_until)
SELECT id, gen_random_uuid(), gen_random_uuid(), 'sending', gen_random_uuid(), now() + INTERVAL '10 minutes' FROM event;
COMMIT;
