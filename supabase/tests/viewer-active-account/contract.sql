\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

-- Contract for 00178: private.viewer_reads_all_organizers() and
-- private.viewer_enrolled_offers() only serve active accounts.
-- Part 1 runs with the rules on master (00163: every organizer has access;
-- 00177: offers of an unapproved club are not public), so the viewer branches
-- are the only way to read the offers of the unapproved club U.
-- Part 2 exercises the subscription gate: it restores the rule of 00107 (00163
-- notes that restoring that body brings the rules back) and launches
-- subscriptions 200 days ago, so club X (and its member coach) have no access
-- while club W keeps an active subscription.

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
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', coalesce(public.test_uuid(p_user)::TEXT, ''), false),
        set_config('request.jwt.claims', CASE WHEN p_user IS NULL THEN ''
            ELSE jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT END, false);
$$;
-- What the current role and claims read of the organizer without access:
-- course 2001, camp 7001, activity 6001, competition 8001, club 1001, coach profile 102.
CREATE FUNCTION public.test_seen_x() RETURNS TEXT LANGUAGE sql AS $$
    SELECT concat_ws(' ',
        'course=' || (SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2001)),
        'camp=' || (SELECT count(*) FROM public.camps WHERE id = public.test_uuid(7001)),
        'activity=' || (SELECT count(*) FROM public.activities WHERE id = public.test_uuid(6001)),
        'competition=' || (SELECT count(*) FROM public.competitions WHERE id = public.test_uuid(8001)),
        'club=' || (SELECT count(*) FROM public.clubs WHERE id = public.test_uuid(1001)),
        'coach=' || (SELECT count(*) FROM public.coach_profiles WHERE id = public.test_uuid(102)))
$$;
-- What the current role and claims read of club W, which has access.
CREATE FUNCTION public.test_seen_w() RETURNS TEXT LANGUAGE sql AS $$
    SELECT concat_ws(' ',
        'course=' || (SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2050)),
        'camp=' || (SELECT count(*) FROM public.camps WHERE id = public.test_uuid(7050)),
        'club=' || (SELECT count(*) FROM public.clubs WHERE id = public.test_uuid(1050)))
$$;
CREATE FUNCTION public.test_check(p_user INTEGER, p_expected TEXT, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_seen TEXT;
BEGIN
    PERFORM public.test_act_as(p_user);
    v_seen := public.test_seen_x();
    PERFORM public.test_assert(v_seen = p_expected, p_label || ' (expected ' || p_expected || ', got ' || v_seen || ')');
END;
$$;
CREATE FUNCTION public.test_check_w(p_user INTEGER, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_seen TEXT;
BEGIN
    PERFORM public.test_act_as(p_user);
    v_seen := public.test_seen_w();
    PERFORM public.test_assert(v_seen = 'course=1 camp=1 club=1', p_label || ' (got ' || v_seen || ')');
END;
$$;
-- What the current role and claims read of the unapproved club U.
CREATE FUNCTION public.test_seen_u() RETURNS TEXT LANGUAGE sql AS $$
    SELECT concat_ws(' ',
        'course=' || (SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2101)),
        'camp=' || (SELECT count(*) FROM public.camps WHERE id = public.test_uuid(7101)),
        'activity=' || (SELECT count(*) FROM public.activities WHERE id = public.test_uuid(6101)),
        'competition=' || (SELECT count(*) FROM public.competitions WHERE id = public.test_uuid(8101)))
$$;
CREATE FUNCTION public.test_check_u(p_user INTEGER, p_expected TEXT, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_seen TEXT;
BEGIN
    PERFORM public.test_act_as(p_user);
    v_seen := public.test_seen_u();
    PERFORM public.test_assert(v_seen = p_expected, p_label || ' (expected ' || p_expected || ', got ' || v_seen || ')');
END;
$$;
-- The helpers are private; these wrappers call them as the superuser with the
-- caller identity of p_user in the JWT claims.
CREATE FUNCTION public.test_reads_all(p_user INTEGER) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
    PERFORM public.test_act_as(p_user);
    RETURN private.viewer_reads_all_organizers();
END;
$$;
CREATE FUNCTION public.test_enrolled(p_user INTEGER) RETURNS TEXT[] LANGUAGE plpgsql AS $$
DECLARE v_kinds TEXT[];
BEGIN
    PERFORM public.test_act_as(p_user);
    SELECT coalesce(array_agg(o.kind ORDER BY o.kind), '{}') INTO v_kinds FROM private.viewer_enrolled_offers() o;
    RETURN v_kinds;
END;
$$;
REVOKE ALL ON FUNCTION public.test_reads_all(INTEGER), public.test_enrolled(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_act_as(INTEGER),
    public.test_seen_x(), public.test_seen_w(), public.test_check(INTEGER, TEXT, TEXT),
    public.test_check_w(INTEGER, TEXT), public.test_seen_u(), public.test_check_u(INTEGER, TEXT, TEXT) TO anon, authenticated;

SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test'
    FROM unnest(ARRAY[1, 2, 10, 11, 12, 20, 21, 22, 30, 31, 32, 40, 41, 42, 43, 44, 45, 50]) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Club X fara acces', 'CLUB', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Antrenor X fara acces', 'COACH', true, NULL),
    (public.test_uuid(10), 'user-10@local.test', 'Antrenor activ', 'COACH', true, NULL),
    (public.test_uuid(11), 'user-11@local.test', 'Antrenor dezactivat', 'COACH', false, NULL),
    (public.test_uuid(12), 'user-12@local.test', 'Antrenor sters', 'COACH', true, now()),
    (public.test_uuid(20), 'user-20@local.test', 'Club activ', 'CLUB', true, NULL),
    (public.test_uuid(21), 'user-21@local.test', 'Club dezactivat', 'CLUB', false, NULL),
    (public.test_uuid(22), 'user-22@local.test', 'Club sters', 'CLUB', true, now()),
    (public.test_uuid(30), 'user-30@local.test', 'Admin activ', 'ADMIN', true, NULL),
    (public.test_uuid(31), 'user-31@local.test', 'Admin dezactivat', 'ADMIN', false, NULL),
    (public.test_uuid(32), 'user-32@local.test', 'Admin sters', 'ADMIN', true, now()),
    (public.test_uuid(40), 'user-40@local.test', 'Parinte activ', 'PARENT', true, NULL),
    (public.test_uuid(41), 'user-41@local.test', 'Parinte dezactivat', 'PARENT', false, NULL),
    (public.test_uuid(42), 'user-42@local.test', 'Parinte sters', 'PARENT', true, now()),
    (public.test_uuid(43), 'user-43@local.test', 'Parinte fara inscrieri', 'PARENT', true, NULL),
    (public.test_uuid(44), 'user-44@local.test', 'Adult activ', 'PARENT', true, NULL),
    (public.test_uuid(45), 'user-45@local.test', 'Adult dezactivat', 'PARENT', false, NULL),
    (public.test_uuid(50), 'user-50@local.test', 'Club W cu acces', 'CLUB', true, NULL);
INSERT INTO public.coach_profiles (id, user_id) VALUES
    (public.test_uuid(102), public.test_uuid(2)), (public.test_uuid(110), public.test_uuid(10)),
    (public.test_uuid(111), public.test_uuid(11)), (public.test_uuid(112), public.test_uuid(12));
INSERT INTO public.sports (id, code, name) VALUES (public.test_uuid(900), 'SWIM', 'Inot');
INSERT INTO public.locations (id, name, type) VALUES (public.test_uuid(950), 'Bazin', 'POOL');
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(1001), public.test_uuid(1), 'Club X', now()),
    (public.test_uuid(1020), public.test_uuid(20), 'Club activ', now()),
    (public.test_uuid(1021), public.test_uuid(21), 'Club dezactivat', now()),
    (public.test_uuid(1022), public.test_uuid(22), 'Club sters', now()),
    (public.test_uuid(1050), public.test_uuid(50), 'Club W', now());
INSERT INTO public.club_coaches (club_id, coach_profile_id) VALUES (public.test_uuid(1001), public.test_uuid(102));
INSERT INTO public.subscriptions (subscriber_type, club_id, status, current_period_end)
    VALUES ('CLUB', public.test_uuid(1050), 'active', now() + INTERVAL '30 days');
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(2001), 'Curs X', public.test_uuid(900), public.test_uuid(2), public.test_uuid(950), public.test_uuid(1001), true),
    (public.test_uuid(2010), 'Curs antrenor activ', public.test_uuid(900), public.test_uuid(10), public.test_uuid(950), NULL, true),
    (public.test_uuid(2011), 'Curs antrenor dezactivat', public.test_uuid(900), public.test_uuid(11), public.test_uuid(950), NULL, true),
    (public.test_uuid(2012), 'Curs antrenor sters', public.test_uuid(900), public.test_uuid(12), public.test_uuid(950), NULL, true),
    (public.test_uuid(2020), 'Curs club activ', public.test_uuid(900), public.test_uuid(20), public.test_uuid(950), public.test_uuid(1020), true),
    (public.test_uuid(2050), 'Curs W', public.test_uuid(900), public.test_uuid(50), public.test_uuid(950), public.test_uuid(1050), true);
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id, coach_id) VALUES
    (public.test_uuid(7001), 'Tabara X', 'tabara-x', current_date + 10, current_date + 15, public.test_uuid(1001), NULL),
    (public.test_uuid(7010), 'Tabara antrenor activ', 'tabara-antrenor', current_date + 10, current_date + 15, NULL, public.test_uuid(10)),
    (public.test_uuid(7020), 'Tabara club activ', 'tabara-club', current_date + 10, current_date + 15, public.test_uuid(1020), NULL),
    (public.test_uuid(7050), 'Tabara W', 'tabara-w', current_date + 10, current_date + 15, public.test_uuid(1050), NULL);
INSERT INTO public.activities (id, name, sport_id, coach_id, location_id, club_id, activity_date, start_time, end_time) VALUES
    (public.test_uuid(6001), 'Activitate X', public.test_uuid(900), public.test_uuid(2), public.test_uuid(950), public.test_uuid(1001), current_date + 3, '10:00', '11:00');
INSERT INTO public.competitions (id, title, slug, description, club_id, start_at, end_at, registration_deadline_at, location_text) VALUES
    (public.test_uuid(8001), 'Competitie X', 'competitie-x', 'Descriere', public.test_uuid(1001),
        now() + INTERVAL '20 days', now() + INTERVAL '21 days', now() + INTERVAL '10 days', 'Timisoara');
INSERT INTO public.children (id, parent_id, name, birth_date)
    SELECT public.test_uuid(v * 10), public.test_uuid(v), 'Copil ' || v, DATE '2016-01-01' FROM unnest(ARRAY[40, 41, 42]) v;
INSERT INTO public.enrollments (kind, entity_id, child_id, status)
    SELECT k.kind, public.test_uuid(k.entity), public.test_uuid(v * 10), 'ACTIVE'
    FROM unnest(ARRAY[40, 41, 42]) v
    CROSS JOIN (VALUES ('COURSE', 2001), ('CAMP', 7001), ('ACTIVITY', 6001), ('COMPETITION', 8001)) k(kind, entity);
INSERT INTO public.enrollments (kind, entity_id, adult_profile_id, status)
    SELECT 'CAMP', public.test_uuid(7001), public.test_uuid(v), 'ACTIVE' FROM unnest(ARRAY[44, 45]) v;
SET session_replication_role = origin;

-- Part 1: the effect on master today (00163 access rule, no restore).
-- 00177 keeps the offers of club U (approved_at IS NULL) out of the public
-- branch of offer_listed(), so only the viewer branches show them.
SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM unnest(ARRAY[3, 46, 47, 48]) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(3), 'user-3@local.test', 'Club U neaprobat', 'CLUB', true, NULL),
    (public.test_uuid(46), 'user-46@local.test', 'Parinte U activ', 'PARENT', true, NULL),
    (public.test_uuid(47), 'user-47@local.test', 'Parinte U dezactivat', 'PARENT', false, NULL),
    (public.test_uuid(48), 'user-48@local.test', 'Parinte U sters', 'PARENT', true, now());
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES (public.test_uuid(1101), public.test_uuid(3), 'Club U', NULL);
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(2101), 'Curs U', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1101), true);
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id) VALUES
    (public.test_uuid(7101), 'Tabara U', 'tabara-u', current_date + 10, current_date + 15, public.test_uuid(1101));
INSERT INTO public.activities (id, name, sport_id, coach_id, location_id, club_id, activity_date, start_time, end_time) VALUES
    (public.test_uuid(6101), 'Activitate U', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1101), current_date + 3, '10:00', '11:00');
INSERT INTO public.competitions (id, title, slug, description, club_id, start_at, end_at, registration_deadline_at, location_text) VALUES
    (public.test_uuid(8101), 'Competitie U', 'competitie-u', 'Descriere', public.test_uuid(1101),
        now() + INTERVAL '20 days', now() + INTERVAL '21 days', now() + INTERVAL '10 days', 'Timisoara');
INSERT INTO public.children (id, parent_id, name, birth_date)
    SELECT public.test_uuid(v * 10), public.test_uuid(v), 'Copil ' || v, DATE '2016-01-01' FROM unnest(ARRAY[46, 47, 48]) v;
INSERT INTO public.enrollments (kind, entity_id, child_id, status)
    SELECT k.kind, public.test_uuid(k.entity), public.test_uuid(v * 10), 'ACTIVE'
    FROM unnest(ARRAY[46, 47, 48]) v
    CROSS JOIN (VALUES ('COURSE', 2101), ('CAMP', 7101), ('ACTIVITY', 6101), ('COMPETITION', 8101)) k(kind, entity);
SET session_replication_role = origin;

SELECT public.test_assert(public.offer_has_access(public.test_uuid(1101), NULL) AND public.offer_has_access(public.test_uuid(1001), NULL)
    AND (SELECT approved_at IS NULL FROM public.clubs WHERE id = public.test_uuid(1101)),
    'unapproved club: 00163 rule in force, club U has access but is not approved');
SET ROLE authenticated;
SELECT public.test_check_u(v, 'course=1 camp=1 activity=1 competition=1',
    format('unapproved club: active organizer %s reads its offers', v)) FROM unnest(ARRAY[10, 20, 30]) v;
SELECT public.test_check_u(46, 'course=1 camp=1 activity=1 competition=1', 'unapproved club: active enrolled parent reads its offers');
SELECT public.test_check_u(43, 'course=0 camp=0 activity=0 competition=0', 'unapproved club: active parent without enrollments reads nothing');
SELECT public.test_check_u(v, 'course=0 camp=0 activity=0 competition=0',
    format('unapproved club: inactive organizer %s reads none of its offers', v)) FROM unnest(ARRAY[11, 12, 21, 22, 31, 32]) v;
-- The course stays visible through my_children_course_ids(), see part 2.
SELECT public.test_check_u(v, 'course=1 camp=0 activity=0 competition=0',
    format('unapproved club: inactive parent %s loses the enrolled-offer branch', v)) FROM unnest(ARRAY[47, 48]) v;
RESET ROLE;
SELECT public.test_act_as(NULL);
SET ROLE anon;
SELECT public.test_assert(public.test_seen_u() = 'course=0 camp=0 activity=0 competition=0', 'unapproved club: anon reads none of its offers');
RESET ROLE;

-- Part 2: organizers without access. Restore the 00107 rule and launch
-- subscriptions 200 days ago.
CREATE OR REPLACE FUNCTION private.subscriber_has_access_at(
    p_club_id UUID,
    p_coach_user_id UUID,
    p_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH settings AS (
        SELECT st.launch_at, st.launch_trial_days
        FROM public.subscription_settings st
        WHERE st.singleton
    )
    SELECT CASE
        WHEN (p_club_id IS NULL) = (p_coach_user_id IS NULL) THEN false
        WHEN NOT EXISTS (SELECT 1 FROM settings WHERE launch_at IS NOT NULL) THEN true
        ELSE COALESCE((
            SELECT CASE s.status
                WHEN 'trialing' THEN p_at < COALESCE(
                    s.trial_end,
                    st.launch_at + make_interval(days => st.launch_trial_days)
                )
                WHEN 'active' THEN p_at < s.current_period_end + interval '1 day'
                WHEN 'past_due' THEN p_at < s.past_due_since + interval '7 days'
                WHEN 'canceled' THEN p_at < s.current_period_end
                ELSE false
            END
            FROM public.subscriptions s
            CROSS JOIN settings st
            WHERE (p_club_id IS NOT NULL AND s.club_id = p_club_id)
               OR (p_coach_user_id IS NOT NULL AND s.coach_user_id = p_coach_user_id)
        ), false)
    END
$$;
SET session_replication_role = replica;
UPDATE public.subscription_settings SET launch_at = now() - INTERVAL '200 days' WHERE singleton;
SET session_replication_role = origin;

SELECT public.test_assert(NOT public.offer_has_access(public.test_uuid(1001), public.test_uuid(2))
    AND NOT public.subscriber_has_access(public.test_uuid(1001), NULL)
    AND NOT public.coach_has_access(public.test_uuid(2))
    AND public.offer_has_access(public.test_uuid(1050), NULL), 'setup: club X and its coach have no access, club W has access');

-- Signatures, security and privileges are the ones from 00116.
SELECT public.test_assert(
    (SELECT pg_get_function_result(p.oid) = 'boolean' AND pg_get_function_identity_arguments(p.oid) = ''
        AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=""']
     FROM pg_proc p WHERE p.oid = 'private.viewer_reads_all_organizers()'::regprocedure),
    'viewer_reads_all_organizers keeps signature, STABLE SECURITY DEFINER and empty search_path');
SELECT public.test_assert(
    (SELECT pg_get_function_result(p.oid) = 'TABLE(kind text, entity_id uuid, club_id uuid, coach_id uuid)'
        AND pg_get_function_identity_arguments(p.oid) = ''
        AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=""']
     FROM pg_proc p WHERE p.oid = 'private.viewer_enrolled_offers()'::regprocedure),
    'viewer_enrolled_offers keeps signature, STABLE SECURITY DEFINER and empty search_path');
SELECT public.test_assert(NOT has_function_privilege(r, f, 'EXECUTE'), format('%s has no EXECUTE on %s', r, f))
FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r
CROSS JOIN unnest(ARRAY['private.viewer_reads_all_organizers()', 'private.viewer_enrolled_offers()']) f;
SELECT public.test_assert(NOT EXISTS (
    SELECT FROM pg_proc p, aclexplode(p.proacl) a
    WHERE p.oid IN ('private.viewer_reads_all_organizers()'::regprocedure, 'private.viewer_enrolled_offers()'::regprocedure)
      AND a.grantee = 0), 'PUBLIC has no EXECUTE on the viewer helpers');
SELECT public.test_assert(has_function_privilege(r, f, 'EXECUTE'), format('%s keeps EXECUTE on %s', r, f))
FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r
CROSS JOIN unnest(ARRAY['public.offer_listed(text, uuid, uuid, uuid)', 'public.club_listed(uuid)', 'public.coach_listed(uuid)']) f;

-- Helpers called directly (superuser, caller identity from the JWT claims).
SELECT public.test_assert(public.test_reads_all(v), format('viewer_reads_all_organizers: true for active user %s', v))
FROM unnest(ARRAY[10, 20, 30]) v;
SELECT public.test_assert(NOT public.test_reads_all(v), format('viewer_reads_all_organizers: false for PARENT %s', v))
FROM unnest(ARRAY[40, 41]) v;
SELECT public.test_assert(NOT public.test_reads_all(NULL), 'viewer_reads_all_organizers: false without a caller');
SELECT public.test_assert(public.test_enrolled(40) = ARRAY['ACTIVITY', 'CAMP', 'COMPETITION', 'COURSE'],
    'viewer_enrolled_offers: active parent gets the four enrolled offers');
SELECT public.test_assert(public.test_enrolled(44) = ARRAY['CAMP'], 'viewer_enrolled_offers: active adult gets the own camp');
SELECT public.test_assert(public.test_enrolled(NULL) = '{}', 'viewer_enrolled_offers: empty without a caller');

-- Active accounts read as before.
SET ROLE authenticated;
SELECT public.test_check(v, 'course=1 camp=1 activity=1 competition=1 club=1 coach=1',
    format('active organizer %s reads every offer, the club and the coach without access', v))
FROM unnest(ARRAY[10, 20, 30]) v;
SELECT public.test_check(40, 'course=1 camp=1 activity=1 competition=1 club=1 coach=1',
    'active parent reads the enrolled offers, their club and coach');
SELECT public.test_check(44, 'course=0 camp=1 activity=0 competition=0 club=1 coach=0',
    'active adult reads the enrolled camp and its club');
SELECT public.test_check(43, 'course=0 camp=0 activity=0 competition=0 club=0 coach=0',
    'active parent without enrollments reads nothing of club X');
SELECT public.test_check_w(v, format('user %s reads club W, which has access', v))
FROM unnest(ARRAY[10, 11, 12, 20, 21, 22, 30, 31, 32, 40, 41, 42, 43]) v;
SELECT public.test_act_as(10);
SELECT public.test_assert((SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2010)) = 1
    AND (SELECT count(*) FROM public.camps WHERE id = public.test_uuid(7010)) = 1
    AND (SELECT count(*) FROM public.coach_profiles WHERE id = public.test_uuid(110)) = 1, 'active COACH reads his own course, camp and profile');
SELECT public.test_act_as(20);
SELECT public.test_assert((SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2020)) = 1
    AND (SELECT count(*) FROM public.camps WHERE id = public.test_uuid(7020)) = 1
    AND (SELECT count(*) FROM public.clubs WHERE id = public.test_uuid(1020)) = 1, 'active CLUB reads his own club, course and camp');
RESET ROLE;

-- Inactive accounts: the helpers refuse them (first failure without 00178).
SELECT public.test_assert(NOT public.test_reads_all(11), 'viewer_reads_all_organizers: false for a disabled COACH');
SELECT public.test_assert(NOT public.test_reads_all(v), format('viewer_reads_all_organizers: false for inactive user %s', v))
FROM unnest(ARRAY[12, 21, 22, 31, 32]) v;
SELECT public.test_assert(public.test_enrolled(v) = '{}', format('viewer_enrolled_offers: empty for inactive user %s', v))
FROM unnest(ARRAY[41, 42, 45]) v;

SET ROLE authenticated;
SELECT public.test_check(v, 'course=0 camp=0 activity=0 competition=0 club=0 coach=0',
    format('inactive organizer %s reads nothing of the organizer without access', v))
FROM unnest(ARRAY[11, 12, 21, 22, 31, 32]) v;
-- The course stays visible through my_children_course_ids() (courses_select),
-- which does not check the account state; 00178 only changes the helpers.
SELECT public.test_check(v, 'course=1 camp=0 activity=0 competition=0 club=0 coach=0',
    format('inactive parent %s loses the enrolled-offer branch', v))
FROM unnest(ARRAY[41, 42]) v;
SELECT public.test_check(45, 'course=0 camp=0 activity=0 competition=0 club=0 coach=0',
    'disabled adult loses the enrolled camp and its club');
SELECT public.test_act_as(11);
SELECT public.test_assert((SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2011)) = 1
    AND (SELECT count(*) FROM public.coach_profiles WHERE id = public.test_uuid(111)) = 1, 'disabled COACH keeps his own course and profile (owner branches)');
SELECT public.test_act_as(12);
SELECT public.test_assert((SELECT count(*) FROM public.courses WHERE id = public.test_uuid(2012)) = 1
    AND (SELECT count(*) FROM public.coach_profiles WHERE id = public.test_uuid(112)) = 1, 'deleted COACH keeps his own course and profile (owner branches)');
SELECT public.test_act_as(21);
SELECT public.test_assert((SELECT count(*) FROM public.clubs WHERE id = public.test_uuid(1021)) = 1, 'disabled CLUB keeps his own club row (owner branch)');
SELECT public.test_act_as(22);
SELECT public.test_assert((SELECT count(*) FROM public.clubs WHERE id = public.test_uuid(1022)) = 1, 'deleted CLUB keeps his own club row (owner branch)');
RESET ROLE;

-- Anonymous visitors are unchanged.
SELECT public.test_act_as(NULL);
SET ROLE anon;
SELECT public.test_assert(public.test_seen_x() = 'course=0 camp=0 activity=0 competition=0 club=0 coach=0', 'anon reads nothing of the organizer without access');
SELECT public.test_assert(public.test_seen_w() = 'course=1 camp=1 club=1', 'anon reads club W, which has access');
RESET ROLE;

\o
SELECT count(*) AS passed_assertions FROM public.test_results;
