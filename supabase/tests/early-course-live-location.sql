\set ON_ERROR_STOP on
\i /tmp/00157_early_course_live_location.sql
BEGIN;

INSERT INTO public.course_occurrences (id, course_id, starts_at, ends_at)
VALUES (public.test_uuid(108), public.test_uuid(11),
    clock_timestamp() + INTERVAL '30 minutes 5 seconds', clock_timestamp() + INTERVAL '90 minutes'),
    (public.test_uuid(109), public.test_uuid(11), clock_timestamp(), clock_timestamp() + INTERVAL '1 hour');

UPDATE public.enrollments SET entity_id=public.test_uuid(12) WHERE id=public.test_uuid(1204);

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
SELECT public.test_assert(public.test_live(1,'start',108,'{"consent":true,"includeEnrolledParents":true}')->>'success'='true',
    'assigned coach selects the enrolled audience at the thirty-minute opening');
SELECT public.test_assert(public.test_live(1,'update',108,public.test_session(108)||public.test_point())->>'success'='true',
    'the early share accepts a location point');
SELECT public.test_assert(EXISTS (
    SELECT FROM jsonb_array_elements(public.coach_live_location_transaction(public.test_uuid(6),'{"action":"list"}')->'sessions') item
    WHERE item->>'occurrenceId'=public.test_uuid(108)::TEXT
), 'the organizing club can discover an early share');
SELECT public.test_assert((public.test_live(6,'read',108,public.test_session(108))->'location'->>'latitude')::NUMERIC=45.75,
    'the organizing club can read the point before the course starts');
SELECT public.test_assert(EXISTS (
    SELECT FROM jsonb_array_elements(public.coach_live_location_transaction(public.test_uuid(2),'{"action":"list"}')->'sessions') item
    WHERE item->>'occurrenceId'=public.test_uuid(108)::TEXT AND NOT (item ? 'location')
), 'the enrolled parent discovers only share metadata without an attendance mark');
SELECT public.test_assert(public.test_live(10,'status',108)->>'code'='NOT_ELIGIBLE',
    'a parent enrolled in a different course cannot discover the share');
SELECT public.test_assert(public.test_live(2,'read',108,public.test_session(108))->>'code'='CONSENT_REQUIRED',
    'an active enrollment does not disclose a point before consent');
SELECT ('coach-live-location:' || (public.test_session(108)->>'sessionId')) AS early_topic \gset
RESET ROLE;

SELECT private.purge_expired_coach_live_locations();
SELECT public.test_assert((SELECT s.expires_at=o.ends_at+INTERVAL '15 minutes'
    FROM public.coach_live_location_sessions s JOIN public.course_occurrences o ON o.id=s.occurrence_id
    WHERE o.id=public.test_uuid(108)), 'cleanup keeps the early share with the existing expiry');

INSERT INTO public.attendance (occurrence_id, child_id, status)
VALUES (public.test_uuid(108), public.test_uuid(202), 'ABSENT');

GRANT INSERT ON public.test_results TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', public.test_uuid(2)::TEXT, true);
SELECT public.test_assert(private.can_receive_coach_live_location_events(:'early_topic'),
    'parent without an attendance mark receives private location invalidations');
SELECT set_config('request.jwt.claim.sub', public.test_uuid(10)::TEXT, true);
SELECT public.test_assert(NOT private.can_receive_coach_live_location_events(:'early_topic'),
    'parent from another course cannot receive location invalidations');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT public.test_assert(public.test_live(2,'consent',108,public.test_session(108)||'{"consent":true}')->>'success'='true',
    'the enrolled parent can opt in before the course starts');
SELECT public.test_assert((public.test_live(2,'read',108,public.test_session(108))->'location'->>'latitude')::NUMERIC=45.75,
    'the consented parent can read the early position without a presence mark');
SELECT public.test_assert(public.test_live(8,'consent',108,public.test_session(108)||'{"consent":true}')->>'success'='true',
    'the enrolled parent can opt in even if their child is marked absent');
SELECT public.test_assert((public.test_live(8,'read',108,public.test_session(108))->'location'->>'latitude')::NUMERIC=45.75,
    'the consented parent of an absent child can read the position');

SELECT public.test_assert(public.test_live(1,'start',109,jsonb_build_object('consent',true,'requestId',public.test_uuid(8109)))->>'success'='true',
    'existing app versions can still start a course share');
SELECT public.test_assert(public.test_live(8,'status',109)->>'code'='NOT_ELIGIBLE',
    'the existing start contract keeps its original audience');
SELECT public.test_live(1,'start',109,jsonb_build_object('consent',true,'includeEnrolledParents',true,'requestId',public.test_uuid(8109)));
SELECT public.test_assert(public.test_live(8,'status',109)->>'code'='NOT_ELIGIBLE',
    'replaying the existing receipt does not widen its audience');
SELECT public.test_live(1,'start',109,'{"consent":true,"includeEnrolledParents":true}');
SELECT public.test_assert(public.test_live(8,'status',109)->>'success'='true',
    'a new explicit start can open the same share to the enrolled audience');
RESET ROLE;

UPDATE public.enrollments SET status='CANCELLED' WHERE id=public.test_uuid(1201);
SET LOCAL ROLE service_role;
SELECT public.test_assert(public.test_live(2,'read',108,public.test_session(108))->>'code'='NOT_ELIGIBLE',
    'cancelling enrollment removes point access even after parent consent');
RESET ROLE;

ROLLBACK;
