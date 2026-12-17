\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

DELETE FROM public.child_health_pending WHERE child_id IN (public.test_uuid(102), public.test_uuid(103));
INSERT INTO public.child_health_pending (child_id, parent_id, allergies, medical_notes, dietary_restrictions) VALUES
    (public.test_uuid(102), public.test_uuid(1), NULL, E'\t \n', E'\r\n'),
    (public.test_uuid(103), public.test_uuid(1), 'polen', E'\n', '  fara gluten ');

\i /tmp/migrations/00192_child_health_pending_blank_whitespace.sql

SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.child_health_pending WHERE child_id = public.test_uuid(102)),
    'whitespace: a pending row with only tabs and line breaks is deleted');
SELECT public.test_assert(
    (SELECT (allergies, medical_notes, dietary_restrictions) FROM public.child_health_pending
        WHERE child_id = public.test_uuid(103)) = ROW('polen'::TEXT, NULL::TEXT, '  fara gluten '::TEXT),
    'whitespace: a blank field is emptied and real text is kept as it was');

\i /tmp/migrations/00192_child_health_pending_blank_whitespace.sql
SELECT public.test_assert(
    (SELECT count(*) FROM public.child_health_pending WHERE child_id = public.test_uuid(103)) = 1,
    'whitespace: running the clean-up again changes nothing');
DELETE FROM public.child_health_pending WHERE child_id = public.test_uuid(103);

\o
SELECT count(*) AS passed FROM public.test_results;
