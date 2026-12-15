-- Admin list of parent feedback across every camp and course (pair PR of spec #510, PR 1 = 00173).
-- Spec: docs/superpowers/specs/2026-12-15-admin-feedback-list.md
--
-- public.admin_feedback_answers() is read-only and ADMIN only. It lets support find one answer without
-- knowing the offer first: newest first, keyset paging on (created_at, id), optional filters for the
-- offer kind, hidden answers only, a maximum score, and a text search over offer title, club name and the
-- parent's name or email. The parent's email is matched but never returned. Moderation keeps using the
-- 00173 RPCs (set_feedback_answer_hidden, admin_delete_feedback_answer), which already write the admin
-- audit log. No table, policy or grant on the feedback tables changes.

CREATE FUNCTION public.admin_feedback_answers(
    p_query TEXT DEFAULT NULL,
    p_offer_kind TEXT DEFAULT NULL,
    p_hidden_only BOOLEAN DEFAULT false,
    p_max_score INTEGER DEFAULT NULL,
    p_before TIMESTAMPTZ DEFAULT NULL,
    p_before_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
    answer_id UUID,
    round_id UUID,
    round_number INTEGER,
    offer_kind TEXT,
    offer_id UUID,
    offer_title TEXT,
    club_id UUID,
    club_name TEXT,
    parent_id UUID,
    parent_name TEXT,
    score INTEGER,
    liked_text TEXT,
    change_text TEXT,
    value_text TEXT,
    would_recommend TEXT,
    created_at TIMESTAMPTZ,
    hidden_at TIMESTAMPTZ,
    hidden_by_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    v_needle TEXT := nullif(lower(btrim(p_query)), '');
BEGIN
    IF NOT (SELECT private.caller_is_active_admin()) THEN
        RAISE EXCEPTION 'Doar administratorii pot vedea toate părerile.'
            USING ERRCODE = '42501', HINT = 'feedback_forbidden';
    END IF;
    IF p_offer_kind IS NOT NULL AND p_offer_kind NOT IN ('CAMP', 'COURSE') THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;

    RETURN QUERY
        SELECT a.id, r.id, r.round_number, r.offer_kind, coalesce(r.camp_id, r.course_id),
               coalesce(c.title, co.name), cl.id, cl.name, a.parent_id, p.name,
               a.score, a.liked_text, a.change_text, a.value_text, a.would_recommend,
               a.created_at, a.hidden_at, hb.name
          FROM public.feedback_answers a
          JOIN public.feedback_rounds r ON r.id = a.round_id
          JOIN public.profiles p ON p.id = a.parent_id
          LEFT JOIN public.camps c ON c.id = r.camp_id
          LEFT JOIN public.courses co ON co.id = r.course_id
          LEFT JOIN public.clubs cl ON cl.id = coalesce(c.club_id, co.club_id)
          LEFT JOIN public.profiles hb ON hb.id = a.hidden_by
         WHERE (p_offer_kind IS NULL OR r.offer_kind = p_offer_kind)
           AND (NOT coalesce(p_hidden_only, false) OR a.hidden_at IS NOT NULL)
           AND (p_max_score IS NULL OR a.score <= p_max_score)
           AND (v_needle IS NULL
                OR strpos(lower(coalesce(c.title, co.name, '')), v_needle) > 0
                OR strpos(lower(coalesce(cl.name, '')), v_needle) > 0
                OR strpos(lower(p.name), v_needle) > 0
                OR strpos(lower(p.email), v_needle) > 0)
           AND (p_before IS NULL
                OR (a.created_at, a.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::UUID)))
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT least(greatest(coalesce(p_limit, 25), 1), 100);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_feedback_answers(TEXT, TEXT, BOOLEAN, INTEGER, TIMESTAMPTZ, UUID, INTEGER)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_feedback_answers(TEXT, TEXT, BOOLEAN, INTEGER, TIMESTAMPTZ, UUID, INTEGER)
    TO authenticated;

NOTIFY pgrst, 'reload schema';
