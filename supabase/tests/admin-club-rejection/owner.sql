\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;
RESET ROLE;

-- The admin club list returns the owner account of each club (00185). Runs after resubmit.sql:
-- club 1001 belongs to user 2 (CLUB), 1002 to user 3 (COACH), 1003 to user 6 (CLUB); 1 is the active ADMIN.
SELECT public.test_assert(NOT has_function_privilege('anon', 'public.admin_clubs()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.admin_clubs()', 'EXECUTE')
    AND (SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.admin_clubs()'::regprocedure),
    'owner: admin_clubs stays SECURITY DEFINER with an empty search_path, signed-in users only');

SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert((SELECT count(*) = 3 FROM public.admin_clubs()), 'owner: the admin still sees every club');
SELECT public.test_assert((SELECT owner_user_id = public.test_uuid(2) AND owner_name = 'Club Nou' AND owner_email = 'user-2@local.test' AND owner_role = 'CLUB'
    FROM public.admin_clubs() WHERE id = public.test_uuid(1001)), 'owner: a club account owner is returned with name, email and role');
SELECT public.test_assert((SELECT owner_user_id = public.test_uuid(3) AND owner_name = 'Antrenor Proprietar' AND owner_email = 'user-3@local.test' AND owner_role = 'COACH'
    FROM public.admin_clubs() WHERE id = public.test_uuid(1002)), 'owner: a coach who owns a club is returned as COACH');
SELECT public.test_assert((SELECT previous_rejection_kind = 'REJECTED' AND resubmit_count = 2
    FROM public.admin_clubs() WHERE id = public.test_uuid(1002)), 'owner: the previous rejection columns are kept');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint('SELECT * FROM public.admin_clubs()') LIKE '42501/%', 'owner: a club owner cannot read the owner list');
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_hint('SELECT * FROM public.admin_clubs()') LIKE '42501/%', 'owner: a parent cannot read the owner list');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_hint('SELECT * FROM public.admin_clubs()') LIKE '42501/%', 'owner: a disabled admin cannot read the owner list');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{}', false);
\o
SELECT format('club owner: %s checks passed in total', count(*)) FROM public.test_results;
