\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;
RESET ROLE;

-- Owner resubmits a rejected or withdrawn club (00180). Runs after contract.sql and starts from its end state:
-- club 1001 (owner 2, CLUB) approved, club 1002 (owner 3, COACH) withdrawn with the reason
-- 'Datele ANAF tot nu se potrivesc', club 1003 (owner 6, CLUB) approved; 1 is the active ADMIN, 4 a PARENT.
SELECT public.test_assert(NOT has_function_privilege('anon', 'public.resubmit_club(uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.resubmit_club(uuid)', 'EXECUTE')
    AND (SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.resubmit_club(uuid)'::regprocedure),
    'resubmit: callable by signed-in users only, SECURITY DEFINER with an empty search_path');
SELECT public.test_assert((SELECT relrowsecurity FROM pg_class WHERE oid = 'private.club_rejection_history'::regclass)
    AND NOT has_table_privilege('authenticated', 'private.club_rejection_history', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'private.club_rejection_history', 'INSERT'),
    'resubmit: the history table is closed to clients');

SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = '42501/club_forbidden', 'resubmit: a parent cannot resubmit');
SELECT public.test_act_as(6);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = '42501/club_forbidden', 'resubmit: the owner of another club cannot resubmit');
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = '42501/club_forbidden', 'resubmit: an admin is not the owner');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1001))$$) = 'P0001/club_not_rejected', 'resubmit: an approved club is refused');
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(9999))$$) = 'PT404/club_not_found', 'resubmit: an unknown club is not found');
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(NULL)$$) = '22023/invalid_request', 'resubmit: a missing id is refused');
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{}', false);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = '42501/club_forbidden', 'resubmit: no session is refused');

SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint($$UPDATE public.clubs SET approved_at = now(), rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL, rejection_kind = NULL WHERE id = public.test_uuid(1002)$$) LIKE '42501/%',
    'resubmit: the owner cannot approve his club');
SELECT public.test_assert(public.test_hint($$UPDATE public.clubs SET rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL, rejection_kind = NULL WHERE id = public.test_uuid(1002)$$) LIKE '42501/%',
    'resubmit: the owner still cannot clear the rejection by hand');
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = 'OK', 'resubmit: the coach who owns the withdrawn club resubmits it');
SELECT public.test_assert((SELECT rejection_reason IS NULL AND rejection_kind IS NULL AND rejected_at IS NULL AND approved_at IS NULL FROM public.my_club()),
    'resubmit: the owner sees the club pending, without the old reason');
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = 'P0001/club_not_rejected', 'resubmit: a second request in a row is refused');
SELECT public.test_act_as(1);
SELECT public.test_assert((SELECT approved_at IS NULL AND rejected_at IS NULL AND rejection_reason IS NULL FROM public.admin_clubs() WHERE id = public.test_uuid(1002)),
    'resubmit: the admin sees the club pending again');
SELECT public.test_assert((SELECT previous_rejection_kind = 'WITHDRAWN' AND previous_rejection_reason = 'Datele ANAF tot nu se potrivesc'
        AND previous_rejected_by_name = 'Admin Unu' AND previous_rejected_at < resubmitted_at AND resubmit_count = 1
    FROM public.admin_clubs() WHERE id = public.test_uuid(1002)),
    'previous rejection: the admin sees the old kind, reason, author and when it was resubmitted');
SELECT public.test_assert((SELECT previous_rejection_kind IS NULL AND previous_rejection_reason IS NULL AND previous_rejected_at IS NULL
        AND previous_rejected_by_name IS NULL AND resubmitted_at IS NULL AND resubmit_count = 0
    FROM public.admin_clubs() WHERE id = public.test_uuid(1001)),
    'previous rejection: a club never resubmitted has no history fields');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint('SELECT * FROM public.admin_clubs()') LIKE '42501/%',
    'previous rejection: the owner cannot read admin_clubs');
RESET ROLE;
SELECT public.test_assert((SELECT count(*) = 1 AND bool_and(rejection_kind = 'WITHDRAWN' AND rejection_reason = 'Datele ANAF tot nu se potrivesc'
        AND rejected_by = public.test_uuid(1) AND resubmitted_by = public.test_uuid(3) AND rejected_at < resubmitted_at)
    FROM private.club_rejection_history WHERE club_id = public.test_uuid(1002)), 'resubmit: the old reason is kept in the history');
SELECT public.test_assert((SELECT count(*) = 1 AND bool_and(actor_user_id = public.test_uuid(3) AND target_entity_type = 'clubs'
        AND metadata ->> 'source' = 'owner' AND metadata ->> 'previous_kind' = 'WITHDRAWN' AND metadata ? 'history_id'
        AND NOT metadata::TEXT LIKE '%ANAF%')
    FROM public.audit_logs WHERE action = 'club.resubmit' AND target_entity_id = public.test_uuid(1002)), 'resubmit: one audit row, without the reason text');
SELECT public.test_assert(public.test_generic_club_audit() = 0, 'resubmit: no generic audit row');

SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1002), 'Lipsește certificatul de înregistrare')$$) = 'OK', 'resubmit: the admin can reject the club again');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = 'OK', 'resubmit: after a new rejection the owner can resubmit again');
RESET ROLE;
SELECT public.test_assert((SELECT count(*) FROM private.club_rejection_history WHERE club_id = public.test_uuid(1002)) = 2
    AND (SELECT rejection_kind = 'REJECTED' AND rejection_reason = 'Lipsește certificatul de înregistrare'
         FROM private.club_rejection_history WHERE club_id = public.test_uuid(1002) ORDER BY resubmitted_at DESC, rejected_at DESC LIMIT 1),
    'resubmit: each resubmission keeps its own reason');
SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert((SELECT previous_rejection_kind = 'REJECTED' AND previous_rejection_reason = 'Lipsește certificatul de înregistrare'
        AND resubmit_count = 2 AND rejected_at IS NULL
    FROM public.admin_clubs() WHERE id = public.test_uuid(1002)),
    'previous rejection: the admin sees the latest one and the number of resubmits');
RESET ROLE;

SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1002), 'Lipsește din nou certificatul')$$) = 'OK', 'resubmit: rejected once more');
RESET ROLE;
UPDATE public.profiles SET enabled = false WHERE id = public.test_uuid(3);
SET ROLE authenticated;
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint($$SELECT public.resubmit_club(public.test_uuid(1002))$$) = '42501/club_forbidden', 'resubmit: a disabled owner cannot resubmit');
RESET ROLE;
UPDATE public.profiles SET enabled = true WHERE id = public.test_uuid(3);
SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.approve_club(public.test_uuid(1002))$$) = 'OK', 'resubmit: the admin can still approve directly');
RESET ROLE;
SELECT public.test_assert((SELECT approved_at IS NOT NULL AND rejected_at IS NULL FROM public.test_club(1002)), 'resubmit: approval clears the last rejection');
SELECT public.test_assert((SELECT confdeltype = 'c' FROM pg_constraint WHERE conrelid = 'private.club_rejection_history'::regclass
    AND contype = 'f' AND confrelid = 'public.clubs'::regclass), 'resubmit: the history goes away with the club');

SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{}', false);
\o
SELECT format('club resubmit: %s checks passed in total', count(*)) FROM public.test_results;
