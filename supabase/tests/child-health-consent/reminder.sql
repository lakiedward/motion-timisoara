\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

SELECT public.test_assert(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'child-health-reminders'
        AND command LIKE '%call_send_health_consent_reminders%' AND schedule = '5 8-17 * * *'),
    'reminder: the job runs hourly in a same-day window so retries stay within the 24h idempotency key');

INSERT INTO public.child_health_reminder_log (parent_id, status, attempts) VALUES (public.test_uuid(1), 'PENDING', 1);
SELECT public.test_assert(
    public.test_hint($$INSERT INTO public.child_health_reminder_log (parent_id) VALUES (public.test_uuid(1))$$)
        = '23505/child_health_reminder_log_pkey',
    'reminder: a parent can have only one reminder row');
SELECT public.test_assert(
    (SELECT count(*) FROM public.child_health_reminder_log WHERE parent_id = public.test_uuid(1)) = 1,
    'reminder: the claim upsert keeps a single row per parent');
INSERT INTO public.child_health_reminder_log (parent_id) VALUES (public.test_uuid(1)) ON CONFLICT (parent_id) DO NOTHING;
SELECT public.test_assert(
    (SELECT attempts FROM public.child_health_reminder_log WHERE parent_id = public.test_uuid(1)) = 1,
    'reminder: a duplicate claim changes nothing');

SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint('SELECT 1 FROM public.child_health_reminder_log') = '42501/-',
    'reminder: a parent cannot read the log');
SELECT public.test_assert(
    public.test_hint($$SELECT public.call_send_health_consent_reminders()$$) = '42501/-',
    'reminder: a parent cannot trigger the sender');
RESET ROLE;

SET ROLE service_role;
SELECT public.test_assert(
    public.test_hint($$UPDATE public.child_health_reminder_log SET status = 'SENT' WHERE parent_id = public.test_uuid(1)$$) = 'OK',
    'reminder: the service role records the result');
RESET ROLE;

SELECT public.test_assert(
    (SELECT updated_at >= created_at AND status = 'SENT' FROM public.child_health_reminder_log
        WHERE parent_id = public.test_uuid(1)),
    'reminder: updates are recorded');
SELECT public.test_assert(
    public.test_hint('SELECT public.call_send_health_consent_reminders()') = 'OK',
    'reminder: without due pending data the caller does nothing');

INSERT INTO public.child_health_pending (child_id, parent_id, allergies, delete_after)
    VALUES (public.test_uuid(101), public.test_uuid(1), 'arahide', now() + INTERVAL '3 days');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM net.http_request_queue$$) = 0
        AND public.test_hint('SELECT public.call_send_health_consent_reminders()') = 'OK'
        AND public.test_count($$SELECT 1 FROM net.http_request_queue$$) = 0,
    'reminder: a due parent whose reminder is already SENT triggers no call');
DELETE FROM public.child_health_pending WHERE child_id = public.test_uuid(101);

SELECT public.test_assert(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'child-health-reminder-log-daily'
        AND command LIKE '%purge_old_child_health_reminder_log%'),
    'reminder: the daily log retention job is scheduled');
INSERT INTO public.child_health_reminder_log (parent_id, status, attempts, sent_at, updated_at) VALUES
    (public.test_uuid(2), 'SENT', 1, now() - INTERVAL '31 days', now() - INTERVAL '31 days'),
    (public.test_uuid(3), 'FAILED', 2, NULL, now() - INTERVAL '31 days'),
    (public.test_uuid(4), 'SKIPPED', 1, NULL, now() - INTERVAL '10 days'),
    (public.test_uuid(7), 'SENT', 1, now() - INTERVAL '31 days', now() - INTERVAL '31 days'),
    (public.test_uuid(8), 'FAILED', 3, NULL, now() - INTERVAL '31 days');
INSERT INTO public.child_health_pending (child_id, parent_id, allergies)
    VALUES (public.test_uuid(701), public.test_uuid(7), 'lactoza');
SELECT public.test_assert(private.purge_old_child_health_reminder_log() = 2,
    'reminder: retention deletes finished rows older than 30 days');
SELECT public.test_assert(
    (SELECT array_agg(parent_id ORDER BY parent_id) FROM public.child_health_reminder_log)
        = ARRAY[public.test_uuid(1), public.test_uuid(3), public.test_uuid(4), public.test_uuid(7)],
    'reminder: retention keeps recent rows, rows still being retried and parents with pending data');
DELETE FROM public.child_health_pending WHERE child_id = public.test_uuid(701);

\o
SELECT count(*) AS passed FROM public.test_results;
