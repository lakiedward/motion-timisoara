\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);

-- Push cut and round state (00184). Runs after contract.sql and organizer.sql and reuses their helpers and accounts:
-- 4 PARENT P1 with Ana enrolled on course 2002, 12 PARENT P4 with no enrollment on course 2001, 2 COACH. Rounds 501-508 are new.
SET session_replication_role = replica;
INSERT INTO public.feedback_rounds (id, offer_kind, camp_id, course_id, parent_id, round_number, opens_at, closes_at, dismissed_at) VALUES
    (public.test_uuid(8401), 'COURSE', NULL, public.test_uuid(2002), public.test_uuid(4), 501, now() - INTERVAL '1 day', now() + INTERVAL '6 days', NULL),
    (public.test_uuid(8402), 'COURSE', NULL, public.test_uuid(2002), public.test_uuid(4), 502, now() - INTERVAL '1 day', now() + INTERVAL '6 days', NULL),
    (public.test_uuid(8403), 'COURSE', NULL, public.test_uuid(2002), public.test_uuid(4), 503, now() + INTERVAL '1 day', now() + INTERVAL '8 days', NULL),
    (public.test_uuid(8404), 'COURSE', NULL, public.test_uuid(2002), public.test_uuid(4), 504, now() - INTERVAL '9 days', now() - INTERVAL '2 days', NULL),
    (public.test_uuid(8405), 'COURSE', NULL, public.test_uuid(2002), public.test_uuid(4), 505, now() - INTERVAL '1 day', now() + INTERVAL '6 days', now()),
    (public.test_uuid(8406), 'COURSE', NULL, public.test_uuid(2001), public.test_uuid(12), 506, now() - INTERVAL '1 day', now() + INTERVAL '6 days', NULL);
INSERT INTO public.feedback_answers (id, round_id, parent_id, score) VALUES
    (public.test_uuid(8501), public.test_uuid(8402), public.test_uuid(4), 4);
SET session_replication_role = origin;

CREATE FUNCTION public.test_state(p_round INTEGER) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_hint TEXT;
BEGIN
    RETURN public.my_feedback_round_state(public.test_uuid(p_round));
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    RETURN SQLSTATE || '/' || coalesce(nullif(v_hint, ''), '-');
END;
$$;
GRANT EXECUTE ON FUNCTION public.test_state(INTEGER) TO anon, authenticated;

SELECT public.test_assert(
    (SELECT p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=""'] FROM pg_proc p
      WHERE p.oid = 'public.my_feedback_round_state(uuid)'::regprocedure)
    AND has_function_privilege('authenticated', 'public.my_feedback_round_state(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.my_feedback_round_state(uuid)', 'EXECUTE')
    AND (SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=""'] FROM pg_proc p
      WHERE p.oid = 'private.feedback_push_message(private.push_events, uuid)'::regprocedure)
    AND NOT has_function_privilege('authenticated', 'private.feedback_push_message(private.push_events, uuid)', 'EXECUTE'),
    'state: the new function is SECURITY DEFINER, STABLE, with an empty search_path, for signed-in users only');

SET ROLE anon;
SELECT public.test_assert(public.test_try('SELECT public.my_feedback_round_state(public.test_uuid(8401))') = '42501', 'state: anon cannot call it');
RESET ROLE;

SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_state(8401) = 'open', 'state: an open round of the parent is open');
SELECT public.test_assert(public.test_state(8402) = 'answered', 'state: an answered round says answered');
SELECT public.test_assert(public.test_state(8403) = 'not_open', 'state: a round that opens tomorrow says not_open');
SELECT public.test_assert(public.test_state(8404) = 'closed', 'state: a round past its end says closed');
SELECT public.test_assert(public.test_state(8405) = 'dismissed', 'state: a round the parent hid says dismissed');
SELECT public.test_assert(public.test_state(8406) = 'PT404/feedback_round_not_found', 'state: a round of another parent is not found (404)');
SELECT public.test_assert(public.test_state(999999) = 'PT404/feedback_round_not_found', 'state: an unknown id gives the same 404');
SELECT public.test_assert(public.test_hint('SELECT public.my_feedback_round_state(NULL)') = '22023/invalid_request', 'state: a null id is an invalid request');
SELECT public.test_assert(
    public.test_count('SELECT * FROM public.my_open_feedback_rounds() WHERE round_id = public.test_uuid(8401)') = 1
    AND public.test_count('SELECT * FROM public.my_open_feedback_rounds() WHERE round_id IN (public.test_uuid(8402), public.test_uuid(8403), public.test_uuid(8404), public.test_uuid(8405))') = 0,
    'state: open agrees with my_open_feedback_rounds');
SELECT public.test_act_as(12);
SELECT public.test_assert(public.test_state(8401) = 'PT404/feedback_round_not_found', 'state: P4 cannot read the state of a round of P1');
SELECT public.test_assert(public.test_state(8406) = 'not_enrolled', 'state: a round on a course without an active enrollment says not_enrolled');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_state(8401) = '42501/feedback_parent_only', 'state: a coach gets parent_only');
RESET ROLE;

SET session_replication_role = replica;
UPDATE public.feedback_rounds SET dismissed_at = now() WHERE id = public.test_uuid(8404);
UPDATE public.feedback_answers SET hidden_at = now() WHERE id = public.test_uuid(8501);
SET session_replication_role = origin;
SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_state(8404) = 'closed' AND public.test_state(8402) = 'answered',
    'state: closed wins over dismissed and an answer hidden by the organizer still says answered');
RESET ROLE;

SET session_replication_role = replica;
INSERT INTO public.feedback_rounds (id, offer_kind, camp_id, course_id, parent_id, round_number, opens_at, closes_at) VALUES
    (public.test_uuid(8408), 'COURSE', NULL, public.test_uuid(2002), public.test_uuid(4), 508, now() - INTERVAL '1 day', now() + INTERVAL '6 days');
SET session_replication_role = origin;
INSERT INTO private.push_events (id, source_type, source_id, not_before, expires_at)
    VALUES (public.test_uuid(8601), 'feedback_round', public.test_uuid(8408), now() - INTERVAL '1 minute', now() + INTERVAL '23 hours');
UPDATE public.courses SET name = repeat('abcd ', 11) || 'efghi jklm nopq' WHERE id = public.test_uuid(2002);
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum merge cursul ' || repeat('abcd ', 11) || 'efghi…? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_uuid(8408), 4) p), 'push: a space at position 61 keeps the 60th-character word');
UPDATE public.courses SET name = repeat('abcd ', 11) || 'efghij klm' WHERE id = public.test_uuid(2002);
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum merge cursul ' || rtrim(repeat('abcd ', 11)) || '…? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_uuid(8408), 4) p), 'push: a word that crosses position 60 is still dropped whole');
UPDATE public.courses SET name = 'Curs independent' WHERE id = public.test_uuid(2002);

\o
SELECT 'round-state: ' || count(*) || ' checks passed' FROM public.test_results
 WHERE label LIKE 'state:%' OR label IN ('push: a space at position 61 keeps the 60th-character word', 'push: a word that crosses position 60 is still dropped whole');
