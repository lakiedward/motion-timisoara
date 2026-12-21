\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

SELECT public.test_assert((SELECT count(*) = 3 AND bool_and(request_id IN (public.test_uuid(1001), public.test_uuid(1002), public.test_uuid(1003)))
    FROM public.attendance_operations), 'migration: receipts older than 30 days are gone, newer ones stay');
SELECT public.test_assert((SELECT (b.attendance, b.accounting, b.enrollments) IS NOT DISTINCT FROM (
        (SELECT jsonb_agg(a ORDER BY a.id) FROM public.attendance a),
        (SELECT jsonb_agg(a ORDER BY a.id) FROM public.attendance_accounting a),
        (SELECT jsonb_agg(e ORDER BY e.id) FROM public.enrollments e)) FROM public.test_before b),
    'migration: attendance, accounting and session balances are untouched');

SELECT public.test_assert(public.test_mark(1, 1001, 401, 'PRESENT') = '{"success":true,"outcome":"recorded","childName":"Nume 401"}', 'replay: old coach mark still returns the name');
SELECT public.test_assert(public.test_scan(1, 1002, 402)->>'childName' = 'Nume 402', 'replay: old scan still returns the name');
SELECT public.test_assert((SELECT v->>'childName' = 'Nume 403' AND v->>'courseName' = 'Curs secret' AND v->>'outcome' = 'recorded'
        AND v->>'childId' = public.test_uuid(403)::TEXT AND v->>'occurrenceId' = public.test_uuid(301)::TEXT
        AND v->>'attendanceStatus' = 'PRESENT' AND v->>'remainingSessions' = '4' AND v ? 'startsAt'
    FROM public.test_entrance(4, 1003, 403) v), 'replay: old entrance returns the whole screen answer');

SELECT public.test_assert(public.test_mark(1, 1101, 406, 'PRESENT')->>'childName' = 'Nume 406', 'COACH mark returns the name');
SELECT public.test_assert(public.test_mark(2, 1102, 407, 'PRESENT')->>'childName' = 'Nume 407', 'CLUB mark returns the name');
SELECT public.test_assert(public.test_mark(5, 1103, 408, 'ABSENT')->>'childName' = 'Nume 408', 'ADMIN mark returns the name');
SELECT public.test_assert(public.test_scan(5, 1104, 409)->>'childName' = 'Nume 409', 'ADMIN scan returns the name');
SELECT public.test_assert(public.test_scan(1, 1105, 410)->>'childName' = 'Nume 410', 'COACH scan returns the name');
SELECT public.test_assert(public.test_bulk(1, 1106, 411) = '{"success":true,"outcome":"recorded"}', 'bulk answer carries no name');
CREATE TEMP TABLE first_entrance AS SELECT public.test_entrance(4, 1107, 412) AS v;
SELECT public.test_assert((SELECT v->>'childName' = 'Nume 412' AND v->>'courseName' = 'Curs secret' AND v->>'outcome' = 'recorded' FROM first_entrance), 'PARENT entrance returns the name');
SELECT public.test_assert((SELECT v FROM first_entrance) = public.test_entrance(4, 1107, 412), 'replay: entrance answer is identical');
SELECT public.test_assert(public.test_mark(1, 1101, 406, 'PRESENT')->>'childName' = 'Nume 406'
    AND public.test_mark(2, 1102, 407, 'PRESENT')->>'childName' = 'Nume 407'
    AND public.test_mark(5, 1103, 408, 'ABSENT')->>'childName' = 'Nume 408'
    AND public.test_scan(1, 1105, 410)->>'childName' = 'Nume 410'
    AND public.test_bulk(1, 1106, 411) = '{"success":true,"outcome":"recorded"}', 'replay: every path answers as the first time');
SELECT public.test_assert(public.test_state(406) = '4/1/PRESENT' AND public.test_state(410) = '4/1/PRESENT' AND public.test_state(411) = '4/1/PRESENT'
    AND public.test_state(412) = '4/1/PRESENT', 'replay: one session is used');
SELECT public.test_assert(public.test_mark(1, 1101, 407, 'PRESENT')->>'code' = 'REQUEST_CONFLICT'
    AND public.test_entrance(4, 1107, 413)->>'code' = 'REQUEST_CONFLICT', 'a request id cannot be reused for another child');
SELECT public.test_assert(public.test_mark(3, 1101, 406, 'PRESENT') = '{"success":false,"code":"FORBIDDEN"}', 'another coach gets no name');
SELECT public.test_assert(public.test_mark(4, 1101, 406, 'PRESENT') = '{"success":false,"code":"FORBIDDEN"}', 'a parent cannot use the coach path');
SELECT public.test_assert(public.test_entrance(6, 1107, 412) = '{"success":false,"code":"CHILD_NOT_FOUND"}', 'another parent gets no name');

SELECT public.test_assert((SELECT count(*) = 10 AND bool_and(result::TEXT !~ 'Nume|Curs') AND bool_and(
        (SELECT bool_and(k IN ('success', 'outcome', 'attendanceStatus', 'remainingSessions')) FROM jsonb_object_keys(result) k))
    FROM public.attendance_operations), 'no stored receipt holds a name, child, course or session');
DO $$ BEGIN
    BEGIN
        INSERT INTO public.attendance_operations (actor_id, request_id, payload_hash, result)
            VALUES (public.test_uuid(1), public.test_uuid(1999), 'x', '{"childName":"Nume"}');
        RAISE EXCEPTION 'a name was stored';
    EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
UPDATE public.children SET qr_token = md5('new') WHERE id = public.test_uuid(410);
SELECT public.test_assert((SELECT v->>'outcome' = 'recorded' AND NOT v ? 'childName' FROM public.test_scan(1, 1105, 410) v), 'replay after a new child code confirms without a name');
UPDATE public.children SET qr_token = md5('child-410') WHERE id = public.test_uuid(410);

SELECT public.test_age(v, INTERVAL '31 days') FROM unnest(ARRAY[1002, 1101, 1105, 1106, 1107]) v;
SELECT public.test_age(1001, INTERVAL '30 days' - INTERVAL '1 minute');
SELECT public.test_assert(public.test_mark(1, 1201, 402, 'ABSENT')->>'outcome' = 'recorded', 'coach corrects an old scan');
SELECT public.test_assert(public.test_mark(1, 1202, 412, 'ABSENT')->>'outcome' = 'recorded', 'coach corrects an old entrance');
CREATE TEMP TABLE before_purge AS SELECT n, public.test_state(n) AS state FROM generate_series(401, 412) n;
SELECT public.test_assert(private.purge_attendance_operations() = 5 AND private.purge_attendance_operations() = 0, 'purge deletes only receipts older than 30 days');
SELECT public.test_assert(EXISTS (SELECT FROM public.attendance_operations WHERE request_id = public.test_uuid(1001)), 'purge keeps a receipt younger than 30 days');
SELECT public.test_assert((SELECT bool_and(public.test_state(n) = state) FROM before_purge), 'purge leaves attendance and balances');

SELECT public.test_assert((SELECT v->>'outcome' = 'duplicate' AND v->>'childName' = 'Nume 410' FROM public.test_scan(1, 1105, 410) v), 'late scan replay is a duplicate with the name');
SELECT public.test_assert(public.test_scan(1, 1002, 402)->>'outcome' = 'duplicate' AND public.test_state(402) = '5/0/ABSENT', 'late scan replay keeps the later correction');
SELECT public.test_assert(public.test_entrance(4, 1107, 412)->>'code' = 'MANUAL_OVERRIDE' AND public.test_state(412) = '5/0/ABSENT', 'late entrance replay keeps the later correction');
SELECT public.test_assert(public.test_entrance(4, 1108, 403)->>'outcome' = 'duplicate' AND public.test_state(403) = '4/1/PRESENT', 'late entrance replay uses no second session');
SELECT public.test_assert(public.test_mark(1, 1101, 406, 'PRESENT')->>'success' = 'true' AND public.test_state(406) = '4/1/PRESENT', 'late mark replay uses no second session');
SELECT public.test_assert(public.test_bulk(1, 1106, 411)->>'outcome' = 'duplicate' AND public.test_state(411) = '4/1/PRESENT', 'late bulk replay uses no second session');
UPDATE public.course_occurrences SET starts_at = now() - INTERVAL '32 days', ends_at = now() - INTERVAL '32 days' + INTERVAL '1 hour' WHERE id = public.test_uuid(301);
SELECT public.test_assert(public.test_entrance(4, 1109, 403)->>'code' = 'OUTSIDE_WINDOW', 'late entrance replay is refused once the session is over');

SELECT public.test_assert((SELECT count(*) = 1 FROM cron.job WHERE jobname = 'attendance-operations-daily' AND schedule = '20 22 * * *'
    AND command = 'SELECT private.purge_attendance_operations();' AND active), 'the purge runs daily');
SELECT public.test_assert(NOT has_function_privilege('authenticated', 'private.purge_attendance_operations()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'private.purge_attendance_operations()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.record_attendance_transaction(uuid,jsonb)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.entrance_checkin(text,uuid,uuid,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.entrance_checkin(text,uuid,uuid,uuid)', 'EXECUTE')
    AND NOT has_table_privilege('authenticated', 'public.attendance_operations', 'SELECT'), 'grants stay closed');
