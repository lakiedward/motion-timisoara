\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

CREATE TABLE public.test_results (label TEXT PRIMARY KEY);
GRANT SELECT, INSERT ON public.test_results TO anon, authenticated, service_role;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
    INSERT INTO public.test_results VALUES (label);
END;
$$;
CREATE FUNCTION public.test_hint(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_hint TEXT; v_constraint TEXT;
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT, v_constraint = CONSTRAINT_NAME;
    RETURN SQLSTATE || '/' || coalesce(nullif(v_hint, ''), nullif(v_constraint, ''), '-');
END;
$$;
CREATE FUNCTION public.test_count(p_sql TEXT) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE v_count BIGINT;
BEGIN
    EXECUTE 'WITH q AS (' || p_sql || ') SELECT count(*) FROM q' INTO v_count;
    RETURN v_count;
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_user)::TEXT, false),
        set_config('request.jwt.claims', jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT, false);
$$;
GRANT EXECUTE ON FUNCTION public.test_assert(BOOLEAN, TEXT), public.test_hint(TEXT), public.test_count(TEXT),
    public.test_act_as(INTEGER) TO anon, authenticated, service_role;

-- Variant A: existing data moved out of children ------------------------------------------------------------

SELECT public.test_assert(
    (SELECT count(*) FROM public.children WHERE allergies IS NOT NULL OR medical_notes IS NOT NULL
        OR dietary_restrictions IS NOT NULL) = 0,
    'migration: no child keeps health data without consent');
SELECT public.test_assert(
    (SELECT array_agg(child_id ORDER BY child_id) FROM public.child_health_pending)
        = ARRAY[public.test_uuid(101), public.test_uuid(103), public.test_uuid(201), public.test_uuid(701)],
    'migration: only children with real health data get a pending row');
SELECT public.test_assert(
    (SELECT (allergies, medical_notes, dietary_restrictions) FROM public.child_health_pending
        WHERE child_id = public.test_uuid(101)) = ROW('arahide'::TEXT, NULL::TEXT, NULL::TEXT),
    'migration: values are kept and a blank field becomes NULL');
SELECT public.test_assert(
    (SELECT delete_after - created_at FROM public.child_health_pending WHERE child_id = public.test_uuid(103))
        = INTERVAL '30 days',
    'migration: pending data expires after 30 days');
SELECT public.test_assert((SELECT swim_level FROM public.children WHERE id = public.test_uuid(101)) = 'yes',
    'migration: swim level stays outside the consent');
SELECT public.test_assert(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'child-health-pending-daily'
        AND command LIKE '%purge_expired_child_health_pending%'),
    'migration: the daily purge job is scheduled');

-- Parent A -------------------------------------------------------------------------------------------------

SET ROLE authenticated;
SELECT public.test_act_as(1);

SELECT public.test_assert(public.test_count('SELECT 1 FROM public.child_health_pending') = 2,
    'parent reads only their own pending rows');
SELECT public.test_assert(public.test_count('SELECT 1 FROM public.child_consent_events') = 0,
    'no consent events exist before a parent acts');
SELECT public.test_assert(
    public.test_hint($$UPDATE public.children SET allergies = 'polen' WHERE id = public.test_uuid(102)$$)
        = '23514/children_health_requires_consent',
    'update with health data and no consent is refused');
SELECT public.test_assert(
    public.test_hint($$INSERT INTO public.children (parent_id, name, birth_date, medical_notes)
        VALUES (public.test_uuid(1), 'Nou', '2019-01-01', 'diabet')$$) = '23514/children_health_requires_consent',
    'insert with health data and no consent is refused');
SELECT public.test_assert(
    public.test_hint($$INSERT INTO public.children (parent_id, name, birth_date, swim_level)
        VALUES (public.test_uuid(1), 'Fara date', '2019-01-01', 'basic')$$) = 'OK',
    'a child without health data is saved without consent');
SELECT public.test_assert(
    public.test_hint($$UPDATE public.children SET health_consent_at = now(), health_consent_version = '1.0'
        WHERE id = public.test_uuid(102)$$) = '42501/health_consent_server_only',
    'the client cannot set the consent columns directly');
SELECT public.test_assert(
    public.test_hint($$INSERT INTO public.children (parent_id, name, birth_date, health_consent_at, health_consent_version)
        VALUES (public.test_uuid(1), 'Fals', '2019-01-01', now(), '1.0')$$) = '42501/health_consent_server_only',
    'the client cannot insert a child with consent already set');
SELECT public.test_assert(
    public.test_hint($$INSERT INTO public.child_consent_events (child_id, parent_id, kind, action, text_version)
        VALUES (public.test_uuid(102), public.test_uuid(1), 'HEALTH', 'GIVEN', '1.0')$$) = '42501/-',
    'the client cannot write consent events');
SELECT public.test_assert(
    public.test_hint($$DELETE FROM public.child_health_pending WHERE child_id = public.test_uuid(101)$$) = '42501/-',
    'the client cannot delete pending rows directly');
SELECT public.test_assert(
    public.test_hint($$SELECT public.set_child_health_consent(public.test_uuid(102), true, 'v1')$$)
        = '22023/invalid_request',
    'an invalid version is refused');
SELECT public.test_assert(
    public.test_hint($$SELECT public.set_child_health_consent(public.test_uuid(102), true, '2.0')$$)
        = '22023/invalid_request',
    'a version other than the current checkbox text is refused');
SELECT public.test_assert(
    public.test_hint($$SELECT public.set_child_health_consent(NULL, true, '1.0')$$) = '22023/invalid_request',
    'a null child is refused');
SELECT public.test_assert(
    public.test_hint($$SELECT public.set_child_health_consent(public.test_uuid(201), true, '1.0')$$)
        = 'P0002/child_not_found',
    'another parent''s child is refused');

SELECT public.test_assert(public.set_child_health_consent(public.test_uuid(102), true, '1.0') IS NOT NULL,
    'consent returns the server date');
SELECT public.test_assert(
    (SELECT health_consent_at BETWEEN now() - INTERVAL '1 minute' AND now() AND health_consent_version = '1.0' FROM public.children
        WHERE id = public.test_uuid(102)),
    'consent date and version come from the server');
SELECT public.test_assert(
    public.test_hint($$UPDATE public.children SET allergies = 'polen', dietary_restrictions = 'fara gluten'
        WHERE id = public.test_uuid(102)$$) = 'OK',
    'with consent the parent saves health data');
SELECT public.set_child_health_consent(public.test_uuid(102), true, '1.0');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM public.child_consent_events WHERE child_id = public.test_uuid(102)
        AND kind = 'HEALTH' AND action = 'GIVEN' AND text_version = '1.0'$$) = 1,
    'a repeated consent with the same version records one GIVEN event');

SELECT public.test_assert(public.set_child_health_consent(public.test_uuid(102), false, '1.0') IS NULL,
    'withdrawal returns NULL');
SELECT public.test_assert(
    (SELECT allergies IS NULL AND dietary_restrictions IS NULL AND health_consent_at IS NULL
        AND health_consent_version IS NULL FROM public.children WHERE id = public.test_uuid(102)),
    'withdrawal empties the fields and the consent');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM public.child_consent_events WHERE child_id = public.test_uuid(102)
        AND action = 'WITHDRAWN'$$) = 1,
    'withdrawal records a WITHDRAWN event');

SELECT public.set_child_health_consent(public.test_uuid(101), true, '1.0');
SELECT public.test_assert(
    (SELECT allergies = 'arahide' AND health_consent_at IS NOT NULL FROM public.children WHERE id = public.test_uuid(101)),
    'variant A: consent restores the pending data');
SELECT public.test_assert(public.test_count($$SELECT 1 FROM public.child_health_pending
        WHERE child_id = public.test_uuid(101)$$) = 0,
    'variant A: the restored pending row is removed');

SELECT public.set_child_health_consent(public.test_uuid(103), false, '1.0');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM public.child_health_pending WHERE child_id = public.test_uuid(103)$$) = 0
        AND (SELECT medical_notes IS NULL FROM public.children WHERE id = public.test_uuid(103)),
    'variant A: "Șterge datele" deletes the pending data');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM public.child_consent_events WHERE child_id = public.test_uuid(103)$$) = 0,
    'variant A: deleting data never consented records no event');

-- Other roles -----------------------------------------------------------------------------------------------

SELECT public.test_act_as(3);
SELECT public.test_assert(
    public.test_hint($$SELECT public.set_child_health_consent(public.test_uuid(101), false, '1.0')$$)
        = 'P0002/child_not_found',
    'a coach cannot act on a child they do not own');
SELECT public.test_assert(public.test_count('SELECT 1 FROM public.child_health_pending') = 0
        AND public.test_count('SELECT 1 FROM public.child_consent_events') = 0,
    'a coach reads no pending data and no consent events');

SELECT public.test_act_as(7);
SELECT public.test_assert(public.set_child_health_consent(public.test_uuid(701), true, '1.0') IS NOT NULL,
    'a coach account that owns the child gives consent');
SELECT public.test_assert((SELECT allergies = 'lactoza' FROM public.children WHERE id = public.test_uuid(701)),
    'the owner coach gets the pending data back');
SELECT public.test_assert(public.set_child_health_consent(public.test_uuid(701), false, '1.0') IS NULL,
    'a coach account that owns the child withdraws consent');
SELECT public.test_assert(
    (SELECT allergies IS NULL AND health_consent_at IS NULL FROM public.children WHERE id = public.test_uuid(701)),
    'withdrawal by the owner coach empties the fields');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM public.child_consent_events WHERE child_id = public.test_uuid(701)$$) = 2,
    'the owner coach records GIVEN and WITHDRAWN events');

SELECT public.test_act_as(8);
SELECT public.test_assert(
    public.test_hint($$SELECT public.set_child_health_consent(public.test_uuid(801), true, '1.0')$$)
        = '42501/health_consent_parent_only',
    'a disabled account cannot call the consent RPC');

SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_count('SELECT 1 FROM public.child_health_pending') = 1
        AND public.test_count('SELECT 1 FROM public.child_consent_events') = 5,
    'the admin reads all pending rows and consent events');

RESET ROLE;
SET ROLE anon;
SELECT public.test_assert(
    public.test_hint($$SELECT 1 FROM public.child_health_pending$$) = '42501/-',
    'anon cannot read pending data');
RESET ROLE;

-- Daily purge -----------------------------------------------------------------------------------------------

UPDATE public.child_health_pending SET delete_after = now() - INTERVAL '1 second' WHERE child_id = public.test_uuid(201);
SELECT public.test_assert(private.purge_expired_child_health_pending() = 1,
    'the purge deletes pending data older than 30 days');
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.child_health_pending),
    'no pending data is left after the purge');

-- Account deletion -------------------------------------------------------------------------------------------

SET session_replication_role = replica;
INSERT INTO public.child_consent_events (child_id, parent_id, kind, action, text_version) VALUES
    (public.test_uuid(501), public.test_uuid(5), 'HEALTH', 'GIVEN', '1.0'),
    (public.test_uuid(601), public.test_uuid(6), 'HEALTH', 'GIVEN', '1.0');
INSERT INTO public.child_health_pending (child_id, parent_id, allergies) VALUES
    (public.test_uuid(501), public.test_uuid(5), 'lapte'), (public.test_uuid(601), public.test_uuid(6), 'oua');
UPDATE public.children SET health_consent_at = now(), health_consent_version = '1.0', allergies = 'nuci'
    WHERE id IN (public.test_uuid(501), public.test_uuid(601));
SET session_replication_role = origin;

SET ROLE authenticated;
SELECT public.test_act_as(5);
SELECT public.test_assert((public.delete_my_account() ->> 'mode') = 'deleted', 'hard deletion of parent C');
SELECT public.test_act_as(6);
SELECT public.test_assert((public.delete_my_account() ->> 'mode') = 'anonymized', 'soft deletion of parent D');
RESET ROLE;

SELECT public.test_assert(
    NOT EXISTS (SELECT 1 FROM public.child_consent_events WHERE parent_id IN (public.test_uuid(5), public.test_uuid(6)))
        AND NOT EXISTS (SELECT 1 FROM public.child_health_pending
            WHERE parent_id IN (public.test_uuid(5), public.test_uuid(6))),
    'deletion removes consent events and pending data');
SELECT public.test_assert(
    (SELECT allergies IS NULL AND health_consent_at IS NULL AND health_consent_version IS NULL
        FROM public.children WHERE id = public.test_uuid(601)),
    'anonymization clears the health data and the consent');
SELECT public.test_assert(
    NOT EXISTS (SELECT 1 FROM public.feedback_rounds WHERE parent_id = public.test_uuid(6))
        AND NOT EXISTS (SELECT 1 FROM public.feedback_answers WHERE parent_id = public.test_uuid(6)),
    'anonymization removes the parent''s feedback rounds and answers');
SELECT public.test_assert(
    public.test_count($$SELECT 1 FROM public.child_consent_events WHERE parent_id = public.test_uuid(1)$$) = 3,
    'other parents keep their consent events');

\o
SELECT count(*) AS passed FROM public.test_results;
