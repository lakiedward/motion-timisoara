\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

-- Users: 1 CLUB owner of A (approved), 2 COACH owner of B (approved, then
-- withdrawn), 3 COACH assigned to B, 4 PARENT with enrollments, 5 ADMIN,
-- 6 COACH without a club, 7 CLUB owner of P (never approved), 8 PARENT
-- without enrollments. Offers: 1 = club A, 2 = club B, 3 = club P, 4 = coach 6
-- without a club. Ids: course 2000+n, activity 6000+n, camp 7000+n,
-- competition 8000+n.

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT, 12, '0'))::UUID
$$;
CREATE TABLE public.test_results (label TEXT PRIMARY KEY);
CREATE TABLE public.test_seen (viewer INTEGER, phase TEXT, what TEXT, n BIGINT, PRIMARY KEY (viewer, phase, what));
GRANT SELECT, INSERT ON public.test_results, public.test_seen TO anon, authenticated, service_role;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
    INSERT INTO public.test_results VALUES (label);
END;
$$;
CREATE FUNCTION public.test_error(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_detail TEXT;
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL;
    RETURN SQLSTATE || '/' || coalesce(v_detail, '') || '/' || SQLERRM;
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', CASE WHEN p_user = 0 THEN '' ELSE public.test_uuid(p_user)::TEXT END, false),
        set_config('request.jwt.claims', CASE WHEN p_user = 0 THEN '{}' ELSE jsonb_build_object('sub', public.test_uuid(p_user),
            'role', 'authenticated')::TEXT END, false);
$$;
CREATE FUNCTION public.test_listed(p_offer INTEGER) RETURNS TEXT LANGUAGE sql AS $$
    SELECT concat_ws(',',
        CASE WHEN EXISTS (SELECT FROM public.courses WHERE id = public.test_uuid(2000 + p_offer)) THEN 'COURSE' END,
        CASE WHEN EXISTS (SELECT FROM public.activities WHERE id = public.test_uuid(6000 + p_offer)) THEN 'ACTIVITY' END,
        CASE WHEN EXISTS (SELECT FROM public.camps WHERE id = public.test_uuid(7000 + p_offer)) THEN 'CAMP' END,
        CASE WHEN EXISTS (SELECT FROM public.competitions WHERE id = public.test_uuid(8000 + p_offer)) THEN 'COMPETITION' END)
$$;
CREATE FUNCTION public.test_snapshot(p_viewer INTEGER, p_phase TEXT) RETURNS VOID LANGUAGE sql AS $$
    INSERT INTO public.test_seen VALUES
        (p_viewer, p_phase, 'offers_b', (SELECT count(*) FROM public.courses WHERE club_id = public.test_uuid(1002))
            + (SELECT count(*) FROM public.activities WHERE club_id = public.test_uuid(1002))
            + (SELECT count(*) FROM public.camps WHERE club_id = public.test_uuid(1002))
            + (SELECT count(*) FROM public.competitions WHERE club_id = public.test_uuid(1002))),
        (p_viewer, p_phase, 'enrollments', (SELECT count(*) FROM public.enrollments WHERE id IN (SELECT public.test_uuid(v) FROM generate_series(9201, 9204) v))),
        (p_viewer, p_phase, 'payments', (SELECT count(*) FROM public.payments WHERE id IN (SELECT public.test_uuid(v) FROM generate_series(9301, 9304) v)));
$$;
CREATE FUNCTION public.test_cash(p_viewer INTEGER, p_phase TEXT) RETURNS VOID LANGUAGE sql AS $$
    INSERT INTO public.test_seen VALUES (p_viewer, p_phase, 'cash_rpc',
        (SELECT count(*) FROM public.get_cash_payments() c WHERE c.payment_id = public.test_uuid(9302)));
$$;
CREATE FUNCTION public.test_enroll(p_kind TEXT, p_offer INTEGER, p_child INTEGER, p_id INTEGER) RETURNS TEXT LANGUAGE sql AS $$
    SELECT public.test_error(format('INSERT INTO public.enrollments (id, kind, entity_id, child_id, status) VALUES (%L, %L, %L, %L, %L)',
        public.test_uuid(p_id), p_kind,
        public.test_uuid(CASE p_kind WHEN 'COURSE' THEN 2000 WHEN 'ACTIVITY' THEN 6000 WHEN 'CAMP' THEN 7000 ELSE 8000 END + p_offer),
        public.test_uuid(p_child), 'PENDING'))
$$;
CREATE FUNCTION public.test_pay(p_enrollment INTEGER, p_id INTEGER) RETURNS TEXT LANGUAGE sql AS $$
    SELECT public.test_error(format('INSERT INTO public.payments (id, enrollment_id, method, status, amount, currency) VALUES (%L, %L, %L, %L, 2500, %L)',
        public.test_uuid(p_id), public.test_uuid(p_enrollment), 'CASH', 'PENDING', 'RON'))
$$;
CREATE FUNCTION public.test_batch(p_offer INTEGER, p_child INTEGER, p_parent INTEGER) RETURNS TEXT LANGUAGE sql AS $$
    SELECT public.test_error(format($q$SELECT public.save_enrollment_batch_with_acceptance(%L, 'ACTIVITY', %L, 'CASH',
        jsonb_build_array(jsonb_build_object('childId', %L, 'amount', 2500, 'currency', 'RON', 'priceVersion', repeat('a', 64),
            'snapshot', jsonb_build_object('schemaVersion', 1, 'kind', 'ACTIVITY', 'entityId', %L, 'childId', %L,
                'sourceUnitAmount', 2500, 'sourceCurrency', 'RON', 'quantity', 1, 'eurRonRateMicros', NULL,
                'amount', 2500, 'currency', 'RON', 'priceVersion', repeat('a', 64)))),
        NULL, jsonb_build_object('termsVersion', '1.0', 'termsSha256', repeat('a', 64)))$q$,
        public.test_uuid(p_parent), public.test_uuid(6000 + p_offer), public.test_uuid(p_child),
        public.test_uuid(6000 + p_offer), public.test_uuid(p_child)))
$$;
CREATE FUNCTION public.test_gate(p_offer INTEGER) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    RETURN concat_ws(',',
        public.enrollment_offer_club_approved('COURSE', public.test_uuid(2000 + p_offer)),
        public.enrollment_offer_club_approved('ACTIVITY', public.test_uuid(6000 + p_offer)),
        public.enrollment_offer_club_approved('CAMP', public.test_uuid(7000 + p_offer)),
        public.enrollment_offer_club_approved('COMPETITION', public.test_uuid(8000 + p_offer)));
END;
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_error(TEXT),
    public.test_act_as(INTEGER), public.test_listed(INTEGER), public.test_snapshot(INTEGER, TEXT), public.test_cash(INTEGER, TEXT),
    public.test_enroll(TEXT, INTEGER, INTEGER, INTEGER), public.test_pay(INTEGER, INTEGER),
    public.test_batch(INTEGER, INTEGER, INTEGER), public.test_gate(INTEGER) TO anon, authenticated, service_role;

SET session_replication_role = replica;
INSERT INTO auth.users (id, email) SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 8) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Club A', 'CLUB', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Antrenor proprietar B', 'COACH', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor membru B', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Parinte inscris', 'PARENT', true, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Admin', 'ADMIN', true, NULL),
    (public.test_uuid(6), 'user-6@local.test', 'Antrenor fara club', 'COACH', true, NULL),
    (public.test_uuid(7), 'user-7@local.test', 'Club P', 'CLUB', true, NULL),
    (public.test_uuid(8), 'user-8@local.test', 'Parinte nou', 'PARENT', true, NULL);
INSERT INTO public.coach_profiles (id, user_id) VALUES
    (public.test_uuid(102), public.test_uuid(2)), (public.test_uuid(103), public.test_uuid(3)), (public.test_uuid(106), public.test_uuid(6));
INSERT INTO public.sports (id, code, name) VALUES (public.test_uuid(900), 'SWIM', 'Inot');
INSERT INTO public.locations (id, name, type) VALUES (public.test_uuid(950), 'Bazin', 'POOL');
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(1001), public.test_uuid(1), 'Club A', now()),
    (public.test_uuid(1002), public.test_uuid(2), 'Club B', now()),
    (public.test_uuid(1003), public.test_uuid(7), 'Club P', NULL);
INSERT INTO public.club_coaches (club_id, coach_profile_id) VALUES
    (public.test_uuid(1002), public.test_uuid(102)), (public.test_uuid(1002), public.test_uuid(103));
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active, price_per_session, currency)
    SELECT public.test_uuid(2000 + n), 'Curs ' || n, public.test_uuid(900), public.test_uuid(CASE WHEN n = 4 THEN 6 ELSE 3 END),
        public.test_uuid(950), CASE WHEN n = 4 THEN NULL ELSE public.test_uuid(1000 + n) END, true, 2500, 'RON'
    FROM generate_series(1, 4) n;
INSERT INTO public.activities (id, name, sport_id, coach_id, location_id, club_id, activity_date, start_time, end_time, price, currency, active)
    SELECT public.test_uuid(6000 + n), 'Activitate ' || n, public.test_uuid(900), public.test_uuid(CASE WHEN n = 4 THEN 6 ELSE 3 END),
        public.test_uuid(950), CASE WHEN n = 4 THEN NULL ELSE public.test_uuid(1000 + n) END, current_date + 7, '10:00', '11:00', 2500, 'RON', true
    FROM generate_series(1, 4) n;
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id, coach_id, allow_cash)
    SELECT public.test_uuid(7000 + n), 'Tabara ' || n, 'tabara-' || n, current_date + 10, current_date + 12,
        CASE WHEN n = 4 THEN NULL ELSE public.test_uuid(1000 + n) END, CASE WHEN n = 4 THEN public.test_uuid(6) END, true
    FROM generate_series(1, 4) n;
INSERT INTO public.camp_coaches (camp_id, coach_profile_id, status) VALUES (public.test_uuid(7002), public.test_uuid(103), 'accepted');
INSERT INTO public.competitions (id, title, slug, description, club_id, coach_id, start_at, end_at, registration_deadline_at, location_text)
    SELECT public.test_uuid(8000 + n), 'Concurs ' || n, 'concurs-' || n, 'x', CASE WHEN n = 4 THEN NULL ELSE public.test_uuid(1000 + n) END,
        CASE WHEN n = 4 THEN public.test_uuid(6) END, now() + INTERVAL '20 days', now() + INTERVAL '21 days', now() + INTERVAL '10 days', 'Timisoara'
    FROM generate_series(1, 4) n;
INSERT INTO public.children (id, parent_id, name, birth_date, qr_token) VALUES
    (public.test_uuid(4001), public.test_uuid(4), 'Copil inscris', DATE '2016-01-01', md5('qr-4001')),
    (public.test_uuid(4002), public.test_uuid(8), 'Copil nou', DATE '2016-01-01', md5('qr-4002'));
SET session_replication_role = origin;

-- Grants and signatures.
SELECT public.test_assert(has_function_privilege('anon', 'public.offer_listed(text, uuid, uuid, uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.offer_listed(text, uuid, uuid, uuid)', 'EXECUTE'),
    'offer_listed keeps EXECUTE for anon and authenticated');
SELECT public.test_assert((SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc
    WHERE oid = 'public.offer_listed(text, uuid, uuid, uuid)'::regprocedure), 'offer_listed stays SECURITY DEFINER with an empty search_path');
\if :{?baseline}
\else
SELECT public.test_assert(NOT has_function_privilege('anon', 'public.enrollment_offer_club_approved(text, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.enrollment_offer_club_approved(text, uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.enrollment_offer_club_approved(text, uuid)', 'EXECUTE'),
    'enrollment_offer_club_approved is service_role only');
SELECT public.test_assert(NOT has_function_privilege('anon', 'private.offer_club_approved(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'private.offer_club_approved(uuid)', 'EXECUTE'), 'private.offer_club_approved is not executable by clients');
\endif

-- 1. Approved club A: listed and enrollable.
SELECT public.test_act_as(0);
SET ROLE anon;
SELECT public.test_assert(public.test_listed(1) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '1: anon lists every offer of an approved club');
RESET ROLE;
SELECT public.test_act_as(8);
SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(1) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '1: a parent lists every offer of an approved club');
RESET ROLE;
SET ROLE service_role;
\if :{?baseline}
\else
SELECT public.test_assert(public.test_gate(1) = 't,t,t,t', '1: the gate accepts every offer kind of an approved club');
\endif
SELECT public.test_assert(public.test_batch(1, 4002, 8) = 'OK', '1: the checkout RPC enrolls in an approved club activity');
SELECT public.test_assert(public.test_enroll('COMPETITION', 1, 4002, 9101) = 'OK', '1: a competition enrollment is accepted');
SELECT public.test_assert(public.test_pay(9101, 9111) = 'OK', '1: a new payment is accepted');
RESET ROLE;

-- 2. Never-approved club P: not listed, enrollment refused.
SELECT public.test_act_as(0);
SET ROLE anon;
SELECT public.test_assert(public.test_listed(3) = '', '2: anon lists no offer of a pending club');
RESET ROLE;
SELECT public.test_act_as(8);
SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(3) = '', '2: a parent lists no offer of a pending club');
SELECT public.test_act_as(7);
SELECT public.test_assert(public.test_listed(3) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '2: the pending club owner still reads his offers');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_listed(3) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '2: ADMIN still reads the pending club offers');
RESET ROLE;
SET ROLE service_role;
SELECT public.test_assert(public.test_gate(3) = 'f,f,f,f', '2: the gate refuses every offer kind of a pending club');
SELECT public.test_assert(public.test_batch(3, 4002, 8) LIKE '23514/CLUB_NOT_APPROVED/Clubul organizator nu este aprobat momentan. Înscrierile sunt oprite.',
    '2: the checkout RPC refuses with CLUB_NOT_APPROVED');
SELECT public.test_assert(public.test_enroll(k, 3, 4002, 9102) LIKE '23514/CLUB_NOT_APPROVED/%', '2: a ' || k || ' enrollment is refused')
    FROM unnest(ARRAY['COURSE', 'ACTIVITY', 'CAMP', 'COMPETITION']) k;
RESET ROLE;
SELECT public.test_assert(NOT EXISTS (SELECT FROM public.enrollments WHERE child_id = public.test_uuid(4002)
    AND entity_id IN (public.test_uuid(2003), public.test_uuid(6003), public.test_uuid(7003), public.test_uuid(8003))), '2: nothing was saved');

-- 3. Club B loses approval after enrollments and payments exist.
SET session_replication_role = replica;
INSERT INTO public.enrollments (id, kind, entity_id, child_id, status, purchased_sessions, remaining_sessions, sessions_used) VALUES
    (public.test_uuid(9201), 'COURSE', public.test_uuid(2002), public.test_uuid(4001), 'ACTIVE', 10, 10, 0),
    (public.test_uuid(9202), 'ACTIVITY', public.test_uuid(6002), public.test_uuid(4001), 'PENDING', 0, 0, 0),
    (public.test_uuid(9203), 'CAMP', public.test_uuid(7002), public.test_uuid(4001), 'ACTIVE', 0, 0, 0),
    (public.test_uuid(9204), 'COMPETITION', public.test_uuid(8002), public.test_uuid(4001), 'ACTIVE', 0, 0, 0);
INSERT INTO public.payments (id, enrollment_id, method, status, amount, currency) VALUES
    (public.test_uuid(9301), public.test_uuid(9201), 'CARD', 'SUCCEEDED', 25000, 'RON'),
    (public.test_uuid(9302), public.test_uuid(9202), 'CASH', 'PENDING', 2500, 'RON'),
    (public.test_uuid(9303), public.test_uuid(9203), 'CARD', 'SUCCEEDED', 90000, 'RON'),
    (public.test_uuid(9304), public.test_uuid(9204), 'CASH', 'SUCCEEDED', 5000, 'RON');
SET session_replication_role = origin;
CREATE TABLE public.test_rows AS
    SELECT 'before'::TEXT AS phase, md5(string_agg(to_jsonb(e)::TEXT, '|' ORDER BY e.id)) AS hash
    FROM public.enrollments e WHERE e.id IN (SELECT public.test_uuid(v) FROM generate_series(9201, 9204) v);
INSERT INTO public.test_rows
    SELECT 'before-pay', md5(string_agg(to_jsonb(p)::TEXT, '|' ORDER BY p.id))
    FROM public.payments p WHERE p.id IN (SELECT public.test_uuid(v) FROM generate_series(9301, 9304) v);

SELECT public.test_act_as(0);
SET ROLE anon;
SELECT public.test_snapshot(0, 'before');
RESET ROLE;
SELECT public.test_act_as(2); SET ROLE authenticated; SELECT public.test_snapshot(2, 'before'); SELECT public.test_cash(2, 'before'); RESET ROLE;
SELECT public.test_act_as(3); SET ROLE authenticated; SELECT public.test_snapshot(3, 'before'); SELECT public.test_cash(3, 'before'); RESET ROLE;
SELECT public.test_act_as(4); SET ROLE authenticated; SELECT public.test_snapshot(4, 'before'); RESET ROLE;
SELECT public.test_act_as(5); SET ROLE authenticated; SELECT public.test_snapshot(5, 'before'); SELECT public.test_cash(5, 'before'); RESET ROLE;
SELECT public.test_act_as(8); SET ROLE authenticated; SELECT public.test_snapshot(8, 'before'); RESET ROLE;

SELECT public.test_act_as(5);
UPDATE public.clubs SET approved_at = NULL, approved_by = NULL WHERE id = public.test_uuid(1002);

SELECT public.test_act_as(0);
SET ROLE anon;
SELECT public.test_assert(public.test_listed(2) = '', '3: anon no longer lists the withdrawn club offers');
SELECT public.test_snapshot(0, 'after');
RESET ROLE;
SELECT public.test_act_as(8); SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(2) = '', '3: a parent without enrollments no longer lists the withdrawn club offers');
SELECT public.test_snapshot(8, 'after'); RESET ROLE;
SELECT public.test_act_as(4); SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(2) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '3: the enrolled parent still reads the offers of his enrollments');
SELECT public.test_snapshot(4, 'after'); RESET ROLE;
SELECT public.test_act_as(2); SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(2) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '3: the COACH club owner still reads his club offers');
SELECT public.test_snapshot(2, 'after'); SELECT public.test_cash(2, 'after'); RESET ROLE;
SELECT public.test_act_as(3); SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(2) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '3: the assigned coach still reads the club offers');
SELECT public.test_snapshot(3, 'after'); SELECT public.test_cash(3, 'after'); RESET ROLE;
SELECT public.test_act_as(5); SET ROLE authenticated;
SELECT public.test_assert(public.test_listed(2) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '3: ADMIN still reads the club offers');
SELECT public.test_snapshot(5, 'after'); SELECT public.test_cash(5, 'after'); RESET ROLE;

SELECT public.test_assert(b.n = 4 AND a.n = 0, '3: anon saw 4 club B offers before and 0 after')
    FROM public.test_seen b JOIN public.test_seen a USING (viewer, what) WHERE viewer = 0 AND what = 'offers_b' AND b.phase = 'before' AND a.phase = 'after';
SELECT public.test_assert(b.n = a.n, format('3: viewer %s still sees the same %s (%s)', viewer, what, a.n))
    FROM public.test_seen b JOIN public.test_seen a USING (viewer, what)
    WHERE b.phase = 'before' AND a.phase = 'after' AND viewer IN (2, 3, 4, 5) ;
SELECT public.test_assert(n = 4, format('3: viewer %s sees the 4 existing %s', viewer, what))
    FROM public.test_seen WHERE phase = 'after' AND viewer IN (4, 5) AND what IN ('enrollments', 'payments');
SELECT public.test_assert(n > 0, format('3: viewer %s still reads club B %s', viewer, what))
    FROM public.test_seen WHERE phase = 'after' AND viewer IN (2, 3, 5) AND what IN ('enrollments', 'cash_rpc');
SELECT public.test_assert(n = 0, format('3: a parent without enrollments sees no %s of others', what))
    FROM public.test_seen WHERE phase = 'after' AND viewer = 8 AND what IN ('enrollments', 'payments');

SET ROLE service_role;
SELECT public.test_assert(public.test_gate(2) = 'f,f,f,f', '3: the gate refuses every offer kind after withdrawal');
SELECT public.test_assert(public.test_batch(2, 4002, 8) LIKE '23514/CLUB_NOT_APPROVED/%', '3: the checkout RPC refuses a new enrollment');
SELECT public.test_assert(public.test_enroll(k, 2, 4002, 9103) LIKE '23514/CLUB_NOT_APPROVED/%', '3: a new ' || k || ' enrollment is refused')
    FROM unnest(ARRAY['COURSE', 'ACTIVITY', 'CAMP', 'COMPETITION']) k;
SELECT public.test_assert(public.test_pay(9201, 9311) LIKE '23514/CLUB_NOT_APPROVED/%', '3: a new payment (renewal) on an existing enrollment is refused');
RESET ROLE;
SELECT public.test_assert((SELECT hash FROM public.test_rows WHERE phase = 'before') =
    (SELECT md5(string_agg(to_jsonb(e)::TEXT, '|' ORDER BY e.id)) FROM public.enrollments e
     WHERE e.id IN (SELECT public.test_uuid(v) FROM generate_series(9201, 9204) v)), '3: existing enrollments are unchanged');
SELECT public.test_assert((SELECT hash FROM public.test_rows WHERE phase = 'before-pay') =
    (SELECT md5(string_agg(to_jsonb(p)::TEXT, '|' ORDER BY p.id)) FROM public.payments p
     WHERE p.id IN (SELECT public.test_uuid(v) FROM generate_series(9301, 9304) v)), '3: existing payments are unchanged');
SELECT public.test_assert(public.test_error($$UPDATE public.payments SET status = 'SUCCEEDED', paid_at = now()
    WHERE id = public.test_uuid(9302)$$) = 'OK', '3: an existing cash payment can still be confirmed');

-- 4. Coach without a club: unchanged.
SELECT public.test_act_as(0);
SET ROLE anon;
SELECT public.test_assert(public.test_listed(4) = 'COURSE,ACTIVITY,CAMP,COMPETITION', '4: anon lists the offers of a coach without a club');
RESET ROLE;
SET ROLE service_role;
SELECT public.test_assert(public.test_gate(4) = 't,t,t,t', '4: the gate accepts offers without a club');
SELECT public.test_assert(public.test_batch(4, 4002, 8) = 'OK', '4: the checkout RPC enrolls in a coach activity');
SELECT public.test_assert(public.test_enroll('CAMP', 4, 4002, 9104) = 'OK', '4: a camp enrollment is accepted');
SELECT public.test_assert(public.test_pay(9104, 9114) = 'OK', '4: a new payment is accepted');
RESET ROLE;

-- Re-approval opens the club again.
SELECT public.test_act_as(5);
UPDATE public.clubs SET approved_at = now(), approved_by = public.test_uuid(5) WHERE id = public.test_uuid(1002);
SELECT public.test_act_as(0);
SET ROLE anon;
SELECT public.test_assert(public.test_listed(2) = 'COURSE,ACTIVITY,CAMP,COMPETITION', 're-approval lists the club offers again');
RESET ROLE;
SET ROLE service_role;
SELECT public.test_assert(public.test_batch(2, 4002, 8) = 'OK', 're-approval accepts new enrollments again');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);

\o
SELECT count(*) AS passed_assertions FROM public.test_results;
