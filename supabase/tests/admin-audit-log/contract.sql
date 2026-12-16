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
CREATE FUNCTION public.test_try(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_user)::TEXT, false),
        set_config('request.jwt.claims', jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT, false);
$$;
CREATE FUNCTION public.test_log_count(p_action TEXT) RETURNS BIGINT LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM public.audit_logs WHERE action = p_action
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_try(TEXT),
    public.test_act_as(INTEGER), public.test_log_count(TEXT) TO anon, authenticated, service_role;

SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 4) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Admin Unu', 'ADMIN', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Club Doi', 'CLUB', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor Trei', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Admin Dezactivat', 'ADMIN', false, NULL);
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(100), public.test_uuid(2), 'Club in asteptare', NULL);
INSERT INTO public.audit_logs (target_entity_id, target_entity_type, action, metadata) VALUES
    (public.test_uuid(900), 'contact', 'CONTACT_FORM', '{"source":"contact-form"}');
INSERT INTO public.audit_logs (actor_user_id, target_entity_id, target_entity_type, action, metadata, timestamp) VALUES
    (public.test_uuid(2), public.test_uuid(100), 'clubs', 'club.resubmit',
        '{"source":"owner","previous_kind":"REJECTED"}', now() - interval '2 days'),
    (public.test_uuid(2), public.test_uuid(100), 'clubs', 'club.other', '{"source":"owner"}', now() - interval '2 days');
SET session_replication_role = origin;

SET ROLE authenticated;

SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_try($$INSERT INTO public.audit_logs (target_entity_id, target_entity_type, action)
    VALUES (gen_random_uuid(), 'x', 'x')$$) = '42501', 'an ADMIN cannot insert audit rows directly');
SELECT public.test_assert(public.test_try($$UPDATE public.audit_logs SET action = 'x'$$) = '42501',
    'an ADMIN cannot edit audit rows');
SELECT public.test_assert(public.test_try($$DELETE FROM public.audit_logs$$) = '42501',
    'an ADMIN cannot delete audit rows');

SELECT public.approve_club(public.test_uuid(100));
SELECT public.test_assert(public.test_log_count('club.approve') = 1, 'approve_club records club.approve once');
SELECT public.test_assert(public.test_log_count('clubs.update') = 0, 'approve_club does not add a generic clubs.update row');
SELECT public.approve_club(public.test_uuid(100));
SELECT public.test_assert(public.test_log_count('club.approve') = 1, 'approving an approved club records nothing');

INSERT INTO public.sports (id, code, name) VALUES (public.test_uuid(200), 'SWIM', 'Inot');
UPDATE public.sports SET name = 'Înot' WHERE id = public.test_uuid(200);
UPDATE public.sports SET name = 'Înot' WHERE id = public.test_uuid(200);
DELETE FROM public.sports WHERE id = public.test_uuid(200);
SELECT public.test_assert(public.test_log_count('sports.insert') = 1, 'admin insert is recorded');
SELECT public.test_assert(public.test_log_count('sports.update') = 1, 'admin update is recorded once; a no-op update is not');
SELECT public.test_assert(public.test_log_count('sports.delete') = 1, 'admin delete is recorded');

UPDATE public.profiles SET name = 'Antrenor Nume Nou', phone = '0711111111' WHERE id = public.test_uuid(3);
SELECT public.test_assert((SELECT columns = ARRAY['name', 'phone'] AND actor_name = 'Admin Unu' AND entity_id = public.test_uuid(3)
    FROM public.admin_audit_log(p_entity_type => 'profiles', p_limit => 10) LIMIT 1), 'profile edit lists changed column names and the admin name');
RESET ROLE;
SELECT public.test_assert(NOT EXISTS (SELECT FROM public.audit_logs WHERE metadata::TEXT LIKE '%Nume Nou%'
    OR metadata::TEXT LIKE '%0711111111%'), 'the log stores no edited values');
SET ROLE authenticated;

SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log()) = 6,
    'admin_audit_log returns admin actions and the owner resubmit, not contact-form or other owner rows');
SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log() WHERE source = 'admin') = 5
    AND (SELECT count(*) FROM public.admin_audit_log() WHERE source = 'owner') = 1,
    'admin_audit_log tells admin rows from owner rows');
SELECT public.test_assert((SELECT action = 'club.resubmit' AND source = 'owner' AND actor_name = 'Club Doi'
        AND entity_type = 'clubs' AND entity_id = public.test_uuid(100)
    FROM public.admin_audit_log(p_before => now() - interval '1 day')),
    'the owner resubmit row names the owner and the club');
SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log(p_limit => 2)) = 2, 'admin_audit_log honours the limit');
SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log(p_entity_type => 'sports')) = 3, 'admin_audit_log filters by entity type');
SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log(p_entity_type => 'clubs')) = 2,
    'the clubs filter shows the approval and the owner resubmit');
SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log(p_before => now() - interval '3 days')) = 0,
    'admin_audit_log pages by time');
SELECT public.test_assert((SELECT count(*) FROM public.admin_audit_log(p_entity_type => 'sports', p_limit => 1)) = 1
    AND (SELECT count(*) FROM public.admin_audit_log(p_before => f.created_at, p_before_id => f.id, p_entity_type => 'sports')) = 2,
    'keyset paging keeps rows written in the same transaction')
    FROM public.admin_audit_log(p_entity_type => 'sports', p_limit => 1) f;

SELECT public.test_act_as(3);
UPDATE public.profiles SET name = 'Antrenor Singur' WHERE id = public.test_uuid(3);
SELECT public.test_assert(public.test_log_count('profiles.update') = 1, 'a coach editing himself is not logged');
SELECT public.test_assert(public.test_try('SELECT * FROM public.admin_audit_log()') = '42501', 'a coach cannot read the log');
SELECT public.test_assert(public.test_try($$SELECT public.log_admin_action_as(public.test_uuid(3), 'user.disable', 'profiles', public.test_uuid(2))$$) = '42501',
    'authenticated cannot call log_admin_action_as');
SELECT public.test_assert(public.test_try('SELECT * FROM public.audit_logs') = 'OK'
    AND (SELECT count(*) FROM public.audit_logs) = 0, 'a coach sees no audit rows');

SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try('SELECT * FROM public.admin_audit_log()') = '42501', 'a disabled admin cannot read the log');
RESET ROLE;

SET ROLE service_role;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.log_admin_action_as(public.test_uuid(1), 'user.disable', 'profiles', public.test_uuid(3));
SELECT public.test_assert(public.test_log_count('user.disable') = 1, 'service role records an action for an active admin');
SELECT public.test_assert(public.test_try($$SELECT public.log_admin_action_as(public.test_uuid(3), 'user.disable', 'profiles', public.test_uuid(2))$$) = '42501',
    'service role cannot attribute an action to a non-admin');
SELECT public.test_assert(public.test_try($$SELECT public.log_admin_action_as(public.test_uuid(4), 'user.disable', 'profiles', public.test_uuid(2))$$) = '42501',
    'service role cannot attribute an action to a disabled admin');
SELECT public.test_assert(public.test_try($$SELECT public.log_admin_action_as(public.test_uuid(1), 'DROP TABLE', 'profiles', public.test_uuid(2))$$) = '22023',
    'log_admin_action_as rejects a malformed action');
UPDATE public.profiles SET enabled = false WHERE id = public.test_uuid(3);
SELECT public.test_assert(public.test_log_count('profiles.update') = 1, 'service-role writes without a user are not logged by the trigger');
SELECT public.test_try($$INSERT INTO public.audit_logs (target_entity_id, target_entity_type, action) VALUES (gen_random_uuid(), 'contact', 'CONTACT_FORM')$$);
SELECT public.test_assert(public.test_log_count('CONTACT_FORM') = 2, 'service role still inserts audit rows (contact-form)');
RESET ROLE;

\o
SELECT 'admin audit log: ' || count(*) || ' checks passed' FROM public.test_results;
