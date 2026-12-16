\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT, 12, '0'))::UUID
$$;
CREATE TABLE public.test_results (label TEXT PRIMARY KEY);
GRANT SELECT, INSERT ON public.test_results TO anon, authenticated, service_role;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
    INSERT INTO public.test_results VALUES (label);
END;
$$;
CREATE FUNCTION public.test_hint(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_hint TEXT;
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    RETURN SQLSTATE || '/' || coalesce(nullif(v_hint, ''), '-');
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_user)::TEXT, false),
        set_config('request.jwt.claims', jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT, false);
$$;
CREATE FUNCTION public.test_club(p_club INTEGER) RETURNS public.clubs
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT * FROM public.clubs WHERE id = public.test_uuid(p_club)
$$;
CREATE FUNCTION public.test_audit(p_action TEXT, p_club INTEGER) RETURNS BIGINT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM public.audit_logs
    WHERE action = p_action AND target_entity_id = public.test_uuid(p_club) AND actor_user_id = public.test_uuid(1)
$$;
CREATE FUNCTION public.test_generic_club_audit() RETURNS BIGINT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM public.audit_logs WHERE action = 'clubs.update'
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_hint(TEXT),
    public.test_act_as(INTEGER), public.test_club(INTEGER), public.test_audit(TEXT, INTEGER), public.test_generic_club_audit()
    TO anon, authenticated, service_role;

-- Fixtures ------------------------------------------------------------------------------------------
-- 1 ADMIN   2 CLUB owner of club 1001 (pending)   3 COACH owner of club 1002 (approved)
-- 4 PARENT  5 disabled ADMIN                      6 CLUB owner of club 1003 (approved)
SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 6) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Admin Unu', 'ADMIN', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Club Nou', 'CLUB', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor Proprietar', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Parinte', 'PARENT', true, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Admin Oprit', 'ADMIN', false, NULL),
    (public.test_uuid(6), 'user-6@local.test', 'Club Vechi', 'CLUB', true, NULL);
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(1001), public.test_uuid(2), 'Club In Asteptare', NULL),
    (public.test_uuid(1002), public.test_uuid(3), 'Club Al Antrenorului', now() - INTERVAL '30 days'),
    (public.test_uuid(1003), public.test_uuid(6), 'Club Aprobat', now() - INTERVAL '30 days');
SET session_replication_role = origin;

SELECT public.test_assert(NOT has_function_privilege('anon', 'public.reject_club(uuid, text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.unapprove_club(uuid, text)', 'EXECUTE'), 'anon cannot execute');
SELECT public.test_assert(NOT has_column_privilege('authenticated', 'public.clubs', 'rejection_reason', 'SELECT')
    AND NOT has_column_privilege('anon', 'public.clubs', 'rejected_at', 'SELECT'), 'no client reads the rejection columns directly');

SET ROLE authenticated;

-- Refused for everyone except an active ADMIN
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1001), 'Lipsesc datele firmei')$$) LIKE '42501/%', 'club owner cannot reject');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint($$SELECT public.unapprove_club(public.test_uuid(1002), 'Lipsesc datele firmei')$$) LIKE '42501/%', 'coach owner cannot withdraw');
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1001), 'Lipsesc datele firmei')$$) LIKE '42501/%', 'parent cannot reject');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_hint($$SELECT public.unapprove_club(public.test_uuid(1003), 'Lipsesc datele firmei')$$) LIKE '42501/%', 'disabled admin cannot withdraw');

-- Reject a pending club
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1001), '  scurt ')$$) = '22023/club_rejection_reason', 'a short reason is refused');
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1001), NULL)$$) = '22023/club_rejection_reason', 'a missing reason is refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.reject_club(public.test_uuid(1001), %L)', repeat('x', 501))) = '22023/club_rejection_reason', 'a reason over 500 characters is refused');
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(9999), 'Lipsesc datele firmei')$$) LIKE 'P0002/%', 'unknown club');
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1003), 'Lipsesc datele firmei')$$) = 'P0001/club_already_approved', 'an approved club is not rejected, it is withdrawn');
SELECT public.test_assert(public.test_hint(E'SELECT public.reject_club(public.test_uuid(1001), E''  Lipsesc   datele\\nfirmei  '')') = 'OK', 'admin rejects a pending club');
SELECT public.test_assert((SELECT c.rejection_kind = 'REJECTED' AND c.rejection_reason = 'Lipsesc datele firmei'
        AND c.rejected_by = public.test_uuid(1) AND c.rejected_at IS NOT NULL AND c.approved_at IS NULL
    FROM public.test_club(1001) c), 'the rejection is stored with a cleaned reason');
SELECT public.test_assert(public.test_audit('club.reject', 1001) = 1, 'the rejection is in the audit log');
SELECT public.test_assert((SELECT rejection_kind = 'REJECTED' AND rejection_reason = 'Lipsesc datele firmei' AND rejected_by_name = 'Admin Unu'
    FROM public.admin_clubs() WHERE id = public.test_uuid(1001)), 'admin_clubs shows the rejection');

-- The owner reads the reason through my_club() and cannot change it
SELECT public.test_act_as(2);
SELECT public.test_assert((SELECT rejection_reason = 'Lipsesc datele firmei' AND rejection_kind = 'REJECTED' FROM public.my_club()), 'owner reads the reason through my_club');
SELECT public.test_assert(public.test_hint($$SELECT rejection_reason FROM public.clubs WHERE id = public.test_uuid(1001)$$) LIKE '42501/%', 'owner cannot select the column directly');
SELECT public.test_assert(public.test_hint($$UPDATE public.clubs SET rejection_reason = NULL, rejected_at = NULL, rejection_kind = NULL, rejected_by = NULL WHERE id = public.test_uuid(1001)$$) LIKE '42501/%', 'owner cannot clear the rejection');
SELECT public.test_assert(public.test_hint($$UPDATE public.clubs SET name = 'Club Redenumit' WHERE id = public.test_uuid(1001)$$) = 'OK', 'owner still edits the club');

-- Withdraw an approved club
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.unapprove_club(public.test_uuid(1001), 'Lipsesc datele firmei')$$) = 'P0001/club_not_approved', 'a pending club cannot be withdrawn');
SELECT public.test_assert(public.test_hint($$SELECT public.unapprove_club(public.test_uuid(1002), 'Datele ANAF nu se potrivesc')$$) = 'OK', 'admin withdraws an approval');
SELECT public.test_assert((SELECT c.approved_at IS NULL AND c.approved_by IS NULL AND c.rejection_kind = 'WITHDRAWN'
        AND c.rejection_reason = 'Datele ANAF nu se potrivesc'
    FROM public.test_club(1002) c), 'withdrawal clears approval and stores the reason');
SELECT public.test_assert(public.test_audit('club.unapprove', 1002) = 1, 'the withdrawal is in the audit log');
SELECT public.test_assert(public.test_generic_club_audit() = 0, 'no duplicate generic audit row');
SELECT public.test_assert(public.test_hint($$SELECT public.reject_club(public.test_uuid(1002), 'Datele ANAF tot nu se potrivesc')$$) = 'OK', 'a withdrawn club can get a new reason');
SELECT public.test_assert((SELECT rejection_kind = 'WITHDRAWN' AND rejection_reason = 'Datele ANAF tot nu se potrivesc' FROM public.test_club(1002)), 'the new reason keeps the withdrawal kind');

SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{}', false);
SET ROLE anon;
SELECT public.test_assert((SELECT count(*) FROM public.clubs WHERE id = public.test_uuid(1002)) = 0, 'a withdrawn club is hidden from visitors');
SET ROLE authenticated;

-- Approval clears the rejection; the trial is not created twice
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint($$SELECT public.approve_club(public.test_uuid(1001))$$) = 'OK', 'admin approves the rejected club');
SELECT public.test_assert((SELECT c.approved_at IS NOT NULL AND c.rejected_at IS NULL AND c.rejection_reason IS NULL
        AND c.rejection_kind IS NULL AND c.rejected_by IS NULL
    FROM public.test_club(1001) c), 'approval clears the rejection');
SELECT public.test_assert(public.test_hint($$SELECT public.unapprove_club(public.test_uuid(1001), 'Retras pentru verificare')$$) = 'OK'
    AND public.test_hint($$SELECT public.approve_club(public.test_uuid(1001))$$) = 'OK', 'withdraw and approve again');
RESET ROLE;
SELECT public.test_assert((SELECT count(*) FROM public.subscriptions WHERE club_id = public.test_uuid(1001)) = 1, 'approving again does not create a second trial');
SELECT public.test_assert(public.test_hint($$UPDATE public.clubs SET rejected_at = now(), rejection_reason = 'Motiv de test lung', rejection_kind = 'REJECTED' WHERE id = public.test_uuid(1003)$$) = '23514/-', 'a club cannot be approved and rejected at once');
SELECT public.test_assert(public.test_hint($$UPDATE public.clubs SET rejected_at = now() WHERE id = public.test_uuid(1001) AND false$$) = 'OK'
    AND public.test_hint($$UPDATE public.clubs SET approved_at = NULL, rejected_at = now() WHERE id = public.test_uuid(1003)$$) = '23514/-', 'a rejection needs a reason and a kind');

\o
SELECT format('admin club rejection: %s checks passed', count(*)) FROM public.test_results;
