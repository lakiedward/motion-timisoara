\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END;
$$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE TABLE public.profiles (id UUID PRIMARY KEY, role TEXT NOT NULL);
CREATE TABLE public.clubs (
    id UUID PRIMARY KEY,
    owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Club',
    approved_at TIMESTAMPTZ
);
CREATE TABLE public.coach_profiles (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE
);
CREATE TABLE public.club_coaches (
    club_id UUID NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    coach_profile_id UUID NOT NULL REFERENCES public.coach_profiles(id) ON DELETE CASCADE,
    PRIMARY KEY (club_id, coach_profile_id)
);
CREATE TABLE public.children (id UUID PRIMARY KEY, parent_id UUID NOT NULL REFERENCES public.profiles(id));
CREATE TABLE public.courses (id UUID PRIMARY KEY, club_id UUID REFERENCES public.clubs(id), coach_id UUID REFERENCES public.profiles(id), active BOOLEAN NOT NULL DEFAULT true);
CREATE TABLE public.camps (id UUID PRIMARY KEY, club_id UUID REFERENCES public.clubs(id), coach_id UUID REFERENCES public.profiles(id));
CREATE TABLE public.activities (id UUID PRIMARY KEY, club_id UUID REFERENCES public.clubs(id), coach_id UUID REFERENCES public.profiles(id), active BOOLEAN NOT NULL DEFAULT true);
CREATE TABLE public.competitions (id UUID PRIMARY KEY, club_id UUID REFERENCES public.clubs(id), coach_id UUID REFERENCES public.profiles(id));
CREATE TABLE public.enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind TEXT NOT NULL CHECK (kind IN ('COURSE', 'CAMP', 'ACTIVITY', 'COMPETITION')),
    entity_id UUID NOT NULL,
    child_id UUID REFERENCES public.children(id),
    adult_profile_id UUID REFERENCES public.profiles(id),
    status TEXT NOT NULL DEFAULT 'PENDING'
);

CREATE FUNCTION public.get_my_role()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid()
$$;
CREATE FUNCTION public.my_club_ids()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT id FROM public.clubs WHERE owner_user_id = auth.uid()
$$;
CREATE FUNCTION public.my_children_course_ids()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT e.entity_id FROM public.enrollments e
    JOIN public.children c ON c.id = e.child_id
    WHERE e.kind = 'COURSE' AND c.parent_id = auth.uid()
$$;
GRANT EXECUTE ON FUNCTION public.get_my_role(), public.my_club_ids(), public.my_children_course_ids() TO anon, authenticated;

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.camps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coach_profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.courses, public.camps, public.activities, public.competitions, public.clubs,
    public.coach_profiles, public.club_coaches TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
CREATE POLICY courses_select ON public.courses FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY camps_select ON public.camps FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY activities_select ON public.activities FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY competitions_select ON public.competitions FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY clubs_select ON public.clubs FOR SELECT TO authenticated USING (true);
CREATE POLICY clubs_select_anon ON public.clubs FOR SELECT TO anon USING (approved_at IS NOT NULL);
CREATE POLICY coach_profiles_select ON public.coach_profiles FOR SELECT TO anon, authenticated USING (true);

-- Accounts. c1 independent coach, c2 independent coach (pays), c3 coach only in club e1,
-- d1 owns club e1 (expires), d2 owns club e2 (paid), b1 parent with an enrollment, b2 parent without.
INSERT INTO public.profiles (id, role) VALUES
    ('00000000-0000-0000-0000-0000000000a1', 'ADMIN'),
    ('00000000-0000-0000-0000-0000000000b1', 'PARENT'),
    ('00000000-0000-0000-0000-0000000000b2', 'PARENT'),
    ('00000000-0000-0000-0000-0000000000c1', 'COACH'),
    ('00000000-0000-0000-0000-0000000000c2', 'COACH'),
    ('00000000-0000-0000-0000-0000000000c3', 'COACH'),
    ('00000000-0000-0000-0000-0000000000d1', 'CLUB'),
    ('00000000-0000-0000-0000-0000000000d2', 'CLUB'),
    ('00000000-0000-0000-0000-0000000000d3', 'CLUB');
INSERT INTO public.clubs (id, owner_user_id, approved_at) VALUES
    ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', now()),
    ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d2', now()),
    ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d3', NULL);
INSERT INTO public.coach_profiles (id, user_id) VALUES
    ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1'),
    ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c2'),
    ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c3');
INSERT INTO public.club_coaches (club_id, coach_profile_id) VALUES
    ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f3');
INSERT INTO public.children (id, parent_id) VALUES
    ('00000000-0000-0000-0000-00000000c0b1', '00000000-0000-0000-0000-0000000000b1');
-- Offers: 1x = c1 own, 2x = c2 own, 3x = club e1, 4x = club e2, 5x = no owner.
INSERT INTO public.courses (id, club_id, coach_id) VALUES
    ('00000000-0000-0000-0000-000000000011', NULL, '00000000-0000-0000-0000-0000000000c1'),
    ('00000000-0000-0000-0000-000000000021', NULL, '00000000-0000-0000-0000-0000000000c2'),
    ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c3'),
    ('00000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-0000000000e2', NULL);
INSERT INTO public.camps (id, club_id, coach_id) VALUES
    ('00000000-0000-0000-0000-000000000012', NULL, '00000000-0000-0000-0000-0000000000c1'),
    ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-0000000000e1', NULL),
    ('00000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-0000000000e2', NULL);
INSERT INTO public.activities (id, club_id, coach_id) VALUES
    ('00000000-0000-0000-0000-000000000013', NULL, '00000000-0000-0000-0000-0000000000c1'),
    ('00000000-0000-0000-0000-000000000043', '00000000-0000-0000-0000-0000000000e2', NULL);
INSERT INTO public.competitions (id, club_id, coach_id) VALUES
    ('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-0000000000e1', NULL),
    ('00000000-0000-0000-0000-000000000054', NULL, NULL);
INSERT INTO public.enrollments (kind, entity_id, child_id, status) VALUES
    ('CAMP', '00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-00000000c0b1', 'ACTIVE');

\i /tmp/migrations/00107_subscriptions.sql
\i /tmp/migrations/00116_subscription_access_rules.sql
\i /tmp/migrations/00117_club_coach_limit.sql
\i /tmp/migrations/00118_subscription_trials.sql
\i /tmp/migrations/00123_subscription_security_fixes.sql
\i /tmp/migrations/00125_revoke_subscriber_access_rpc.sql
\i /tmp/migrations/00163_free_organizer_accounts.sql

CREATE FUNCTION pg_temp.expect(p_ok boolean, p_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', p_message; END IF;
END;
$$;
CREATE FUNCTION pg_temp.refusal(p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    v_message text;
    v_detail text;
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN check_violation THEN
        GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
        RETURN v_message || '|' || COALESCE(v_detail, '');
    END;
    RETURN NULL;
END;
$$;
CREATE FUNCTION pg_temp.visible(p_role text, p_user text, p_sql text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_count bigint;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', COALESCE(p_user, ''), true);
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_sql INTO v_count;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v_count;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.visible(text, text, text) TO anon, authenticated;

-- Worst case for a free account: launched long ago, every subscription expired or past due,
-- the club e2 on the smallest plan with a scheduled downgrade and an open Checkout hold.
UPDATE public.subscription_settings SET launch_at = now() - interval '400 days';
UPDATE public.subscriptions SET status = 'expired', plan_code = NULL, current_period_end = NULL, trial_end = now() - interval '300 days';
UPDATE public.subscriptions SET status = 'past_due', past_due_since = now() - interval '60 days'
    WHERE coach_user_id = '00000000-0000-0000-0000-0000000000c2';
UPDATE public.subscriptions SET status = 'canceled', plan_code = 'CLUB_START', scheduled_plan_code = 'CLUB_START',
    current_period_end = now() - interval '10 days', checkout_plan_code = 'CLUB_START', checkout_expires_at = now() + interval '30 minutes'
    WHERE club_id = '00000000-0000-0000-0000-0000000000e2';
DELETE FROM public.subscriptions WHERE coach_user_id = '00000000-0000-0000-0000-0000000000c1';

DO $$
DECLARE
    v_all CONSTANT text := 'SELECT count(*) FROM public.%s';
BEGIN
    PERFORM pg_temp.expect(pg_temp.visible('anon', NULL, format(v_all, 'courses')) = 4, 'anon sees every course');
    PERFORM pg_temp.expect(pg_temp.visible('anon', NULL, format(v_all, 'camps')) = 3, 'anon sees every camp');
    PERFORM pg_temp.expect(pg_temp.visible('anon', NULL, format(v_all, 'activities')) = 2, 'anon sees every activity');
    PERFORM pg_temp.expect(pg_temp.visible('anon', NULL, format(v_all, 'competitions')) = 2, 'anon sees every competition');
    PERFORM pg_temp.expect(pg_temp.visible('anon', NULL, format(v_all, 'clubs')) = 2, 'anon sees every approved club');
    PERFORM pg_temp.expect(pg_temp.visible('anon', NULL, format(v_all, 'coach_profiles')) = 3, 'anon sees every coach, also one without a row');
    PERFORM pg_temp.expect(pg_temp.visible('authenticated', '00000000-0000-0000-0000-0000000000b2', format(v_all, 'courses')) = 4,
        'a parent without enrollments sees every course');
    PERFORM pg_temp.expect(pg_temp.visible('authenticated', '00000000-0000-0000-0000-0000000000b2', format(v_all, 'clubs')) = 2,
        'a parent without enrollments sees every approved club');
    PERFORM pg_temp.expect(public.offer_has_access(NULL, '00000000-0000-0000-0000-0000000000c1'), 'coach without a subscription row has access');
    PERFORM pg_temp.expect(public.coach_has_access('00000000-0000-0000-0000-0000000000c3'), 'club coach has access');
    PERFORM pg_temp.expect(NOT public.subscriber_has_access(NULL, NULL), 'a malformed subscriber is still refused');
    PERFORM pg_temp.expect(NOT public.subscriber_has_access('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1'),
        'club and coach together are still refused');
END;
$$;

DO $$
BEGIN
    PERFORM pg_temp.expect(pg_temp.refusal($q$INSERT INTO public.enrollments (kind, entity_id, child_id)
        VALUES ('COURSE', '00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-00000000c0b1')$q$) IS NULL,
        'coach course without a subscription accepts');
    PERFORM pg_temp.expect(pg_temp.refusal($q$INSERT INTO public.enrollments (kind, entity_id, adult_profile_id)
        VALUES ('CAMP', '00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-0000000000b1')$q$) IS NULL,
        'expired club camp accepts an adult');
    PERFORM pg_temp.expect(pg_temp.refusal($q$INSERT INTO public.enrollments (kind, entity_id, child_id)
        VALUES ('COMPETITION', '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-00000000c0b1')$q$) IS NULL,
        'expired club competition accepts');
    PERFORM pg_temp.expect(pg_temp.refusal($q$INSERT INTO public.enrollments (kind, entity_id, child_id)
        VALUES ('ACTIVITY', '00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-00000000c0b1')$q$) IS NULL,
        'coach activity accepts');
    PERFORM pg_temp.expect(pg_temp.refusal($q$INSERT INTO public.enrollments (kind, entity_id, child_id)
        VALUES ('COURSE', '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-00000000c0b1')$q$) IS NULL,
        'past-due coach course accepts');
    PERFORM pg_temp.expect(public.enrollment_offer_has_access('COURSE', '00000000-0000-0000-0000-000000000041'),
        'canceled club course is open for renewals and package checkout');
END;
$$;

INSERT INTO public.profiles (id, role)
    SELECT ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'COACH' FROM generate_series(1, 12) i;
INSERT INTO public.coach_profiles (id, user_id)
    SELECT ('00000000-0000-0000-0000-0000000002' || lpad(i::text, 2, '0'))::uuid,
           ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid FROM generate_series(1, 12) i;
DO $$
BEGIN
    PERFORM pg_temp.expect(pg_temp.refusal($q$INSERT INTO public.club_coaches (club_id, coach_profile_id)
        SELECT '00000000-0000-0000-0000-0000000000e2', ('00000000-0000-0000-0000-0000000002' || lpad(i::text, 2, '0'))::uuid
        FROM generate_series(1, 12) i$q$) IS NULL, 'Club Start plan, downgrade and Checkout hold no longer cap coaches');
    PERFORM pg_temp.expect((SELECT count(*) FROM public.club_coaches WHERE club_id = '00000000-0000-0000-0000-0000000000e2') = 12,
        'twelve coaches in club e2');
    PERFORM pg_temp.expect(public.club_coach_capacity('00000000-0000-0000-0000-0000000000e2', NULL)
        = '{"coachCount": 12, "coachLimit": null, "hasRoom": true, "planCoachLimit": null, "coachesToRemove": null}'::jsonb,
        'capacity reports no limit');
END;
$$;

ROLLBACK;
\echo 'free organizer accounts: all assertions passed'
