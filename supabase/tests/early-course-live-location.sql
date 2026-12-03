\set ON_ERROR_STOP on
\i /tmp/00157_early_course_live_location.sql
BEGIN;

INSERT INTO public.course_occurrences (id, course_id, starts_at, ends_at)
VALUES (public.test_uuid(108), public.test_uuid(11),
    clock_timestamp() + INTERVAL '30 minutes 5 seconds', clock_timestamp() + INTERVAL '90 minutes');

SET LOCAL ROLE service_role;
SELECT public.test_assert(public.test_live(1,'start',108,'{"consent":true}')->>'code'='SESSION_EXPIRED',
    'assigned coach cannot share before the thirty-minute opening');
RESET ROLE;

UPDATE public.course_occurrences SET starts_at = clock_timestamp() + INTERVAL '30 minutes'
WHERE id = public.test_uuid(108);

SET LOCAL ROLE service_role;
SELECT public.test_assert(public.test_live(3,'start',108,'{"consent":true}')->>'code'='FORBIDDEN',
    'other coach still cannot start a share');
SELECT public.test_assert(public.test_live(1,'start',108,'{"consent":false}')->>'code'='CONSENT_REQUIRED',
    'early sharing still requires the coach to opt in');
SELECT public.test_assert(public.test_live(1,'start',108,'{"consent":true}')->>'success'='true',
    'assigned coach starts at the thirty-minute opening');
SELECT public.test_assert(public.test_live(1,'update',108,public.test_session(108)||public.test_point())->>'success'='true',
    'the early share accepts a location point');
SELECT public.test_assert(EXISTS (
    SELECT FROM jsonb_array_elements(public.coach_live_location_transaction(public.test_uuid(6),'{"action":"list"}')->'sessions') item
    WHERE item->>'occurrenceId'=public.test_uuid(108)::TEXT
), 'the organizing club can discover an early share');
SELECT public.test_assert((public.test_live(6,'read',108,public.test_session(108))->'location'->>'latitude')::NUMERIC=45.75,
    'the organizing club can read the point before the course starts');
SELECT public.test_assert(public.test_live(2,'status',108)->>'code'='NOT_ELIGIBLE',
    'an enrolled parent still needs a presence mark');
RESET ROLE;

SELECT private.purge_expired_coach_live_locations();
SELECT public.test_assert((SELECT s.expires_at=o.ends_at+INTERVAL '15 minutes'
    FROM public.coach_live_location_sessions s JOIN public.course_occurrences o ON o.id=s.occurrence_id
    WHERE o.id=public.test_uuid(108)), 'cleanup keeps the early share with the existing expiry');

INSERT INTO public.attendance (occurrence_id, child_id, status)
VALUES (public.test_uuid(108), public.test_uuid(201), 'PRESENT');

SET LOCAL ROLE service_role;
SELECT public.test_assert(public.test_live(2,'read',108,public.test_session(108))->>'code'='CONSENT_REQUIRED',
    'a present child does not grant location without parent consent');
SELECT public.test_assert(public.test_live(2,'consent',108,public.test_session(108)||'{"consent":true}')->>'success'='true',
    'the eligible parent can opt in before the course starts');
SELECT public.test_assert((public.test_live(2,'read',108,public.test_session(108))->'location'->>'latitude')::NUMERIC=45.75,
    'the eligible opted-in parent can read the early position');
RESET ROLE;

ROLLBACK;
