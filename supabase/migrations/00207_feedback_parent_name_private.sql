DO $guard$
DECLARE
    v_function REGPROCEDURE;
    v_md5 TEXT;
BEGIN
    FOR v_function, v_md5 IN
        SELECT * FROM (VALUES
            ('public.list_offer_feedback(text,uuid,boolean)'::REGPROCEDURE, 'ec3ed16536e78a000cc0352323ece638'),
            ('private.feedback_row_visible(uuid,text,uuid)'::REGPROCEDURE, '04df25e41074cca84872bce257cc7da3'),
            ('private.feedback_answer_visible(uuid,text,uuid,boolean)'::REGPROCEDURE, '129e1e52b5292a871e2756422a012e2f')
        ) AS reviewed(signature, source_md5)
    LOOP
        IF NOT EXISTS (SELECT FROM pg_proc WHERE oid = v_function AND md5(prosrc) = v_md5) THEN
            RAISE EXCEPTION '% differs from the reviewed source; stop and compare', v_function;
        END IF;
    END LOOP;
END
$guard$;

CREATE OR REPLACE FUNCTION private.feedback_row_visible(p_parent_id UUID, p_offer_kind TEXT, p_offer_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (p_parent_id = (SELECT auth.uid()) AND (SELECT private.caller_is_active()))
        OR coalesce(private.caller_feedback_access(p_offer_kind, p_offer_id) IN ('OWNER', 'ADMIN'), false)
$$;

CREATE OR REPLACE FUNCTION private.feedback_answer_visible(p_parent_id UUID, p_offer_kind TEXT, p_offer_id UUID, p_hidden BOOLEAN)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (p_parent_id = (SELECT auth.uid()) AND (SELECT private.caller_is_active()))
        OR coalesce(private.caller_feedback_access(p_offer_kind, p_offer_id) IN ('OWNER', 'ADMIN'), false)
$$;

CREATE OR REPLACE FUNCTION public.list_offer_feedback(
    p_offer_kind TEXT,
    p_offer_id UUID,
    p_include_hidden BOOLEAN DEFAULT false
)
RETURNS TABLE (
    answer_id UUID,
    round_id UUID,
    round_number INTEGER,
    parent_name TEXT,
    score INTEGER,
    liked_text TEXT,
    change_text TEXT,
    value_text TEXT,
    would_recommend TEXT,
    created_at TIMESTAMPTZ,
    hidden_at TIMESTAMPTZ,
    can_moderate BOOLEAN,
    round_answer_count INTEGER,
    round_average_score NUMERIC,
    offer_answer_count INTEGER,
    offer_average_score NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    v_access TEXT;
    v_moderate BOOLEAN;
BEGIN
    IF p_offer_kind IS NULL OR p_offer_kind NOT IN ('CAMP', 'COURSE') OR p_offer_id IS NULL THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;
    v_access := private.caller_feedback_access(p_offer_kind, p_offer_id);
    IF v_access IS NULL THEN
        RAISE EXCEPTION 'Nu ai acces la părerile acestei oferte.'
            USING ERRCODE = '42501', HINT = 'feedback_forbidden';
    END IF;
    v_moderate := v_access IN ('OWNER', 'ADMIN');

    RETURN QUERY
        WITH answers AS (
            SELECT a.id, a.round_id, r.round_number, a.parent_id, a.score, a.liked_text, a.change_text,
                   a.value_text, a.would_recommend, a.created_at, a.hidden_at
              FROM public.feedback_rounds r
              JOIN public.feedback_answers a ON a.round_id = r.id
             WHERE (p_offer_kind = 'CAMP' AND r.offer_kind = 'CAMP' AND r.camp_id = p_offer_id)
                OR (p_offer_kind = 'COURSE' AND r.offer_kind = 'COURSE' AND r.course_id = p_offer_id)
        ), per_round AS (
            SELECT x.round_number, count(*)::INTEGER AS n, round(avg(x.score), 2) AS average
              FROM answers x WHERE x.hidden_at IS NULL GROUP BY x.round_number
        ), per_offer AS (
            SELECT count(*)::INTEGER AS n, round(avg(x.score), 2) AS average
              FROM answers x WHERE x.hidden_at IS NULL
        )
        SELECT x.id, x.round_id, x.round_number, CASE WHEN v_moderate THEN p.name END, x.score, x.liked_text, x.change_text, x.value_text,
               x.would_recommend, x.created_at, x.hidden_at, v_moderate,
               coalesce(pr.n, 0), pr.average, po.n, po.average
          FROM answers x
          JOIN public.profiles p ON p.id = x.parent_id
          LEFT JOIN per_round pr ON pr.round_number = x.round_number
          CROSS JOIN per_offer po
         WHERE x.hidden_at IS NULL OR (v_moderate AND coalesce(p_include_hidden, false))
         ORDER BY x.created_at DESC, x.id DESC;
END;
$$;

NOTIFY pgrst, 'reload schema';
