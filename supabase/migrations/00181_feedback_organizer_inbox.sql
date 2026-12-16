-- Parent feedback for camps and courses, PR 3 (organizer side): the offers with feedback and a "new answers" count.
-- Number 00181: 00179 is on master (PR #536) and 00180 is held by open PR #539 (club resubmit); independent of both.
-- Spec: docs/superpowers/specs/2026-12-15-camp-course-feedback.md ("Who sees the answers", "Notifications":
-- "Organizer: a badge with new answers in the panel; no email in version 1"). Builds on 00173 (feedback tables,
-- private.caller_feedback_access, list_offer_feedback, set_feedback_answer_hidden).
--
-- Design
--   private.feedback_offer_reads keeps, per organizer account and offer, when that account last opened the
--   answers of the offer. It is not readable by clients (RLS on, no grants); only the two functions below use it.
--   offer_id is a camp or course id without a foreign key (one column for both kinds); a row of a deleted offer
--   holds only a timestamp and is never returned, because the summary starts from existing answers. Rows go away
--   with the account (ON DELETE CASCADE on profiles).
--   public.my_offer_feedback_summary() returns one row per camp or course whose answers the caller reads as
--   organizer (private.caller_feedback_access = OWNER or COACH): title, visible answers, average score, new
--   visible answers since the caller's last visit, and the time of the latest visible answer. Hidden answers
--   never count, as in list_offer_feedback. An assigned coach sees an offer only when it has a visible answer;
--   the owner also sees an offer whose answers are all hidden, so he can show them again. Admin access alone
--   returns nothing: admins read every answer in the admin "Păreri" page (00174), and an offer list of the whole
--   platform has no place in the coach panel.
--   public.mark_offer_feedback_seen(kind, id) records the visit for any account with access to the offer
--   (OWNER, COACH or ADMIN), otherwise 42501. It never moves the time backwards.
--   Both functions refuse anonymous and inactive accounts (disabled or soft-deleted) with 42501.
-- No change to existing objects. New functions are added to src/lib/database.types.ts.

CREATE TABLE private.feedback_offer_reads (
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    offer_kind TEXT NOT NULL CHECK (offer_kind IN ('CAMP', 'COURSE')),
    offer_id UUID NOT NULL,
    seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, offer_kind, offer_id)
);
ALTER TABLE private.feedback_offer_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.feedback_offer_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.feedback_offer_reads TO service_role;

CREATE FUNCTION public.my_offer_feedback_summary()
RETURNS TABLE (
    offer_kind TEXT,
    offer_id UUID,
    offer_title TEXT,
    answer_count INTEGER,
    average_score NUMERIC,
    new_count INTEGER,
    last_answer_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    v_user UUID := (SELECT auth.uid());
BEGIN
    IF v_user IS NULL OR NOT (SELECT private.caller_is_active()) THEN
        RAISE EXCEPTION 'Nu ai acces la păreri.' USING ERRCODE = '42501', HINT = 'feedback_forbidden';
    END IF;

    RETURN QUERY
        WITH offers AS (
            SELECT DISTINCT r.offer_kind AS kind, coalesce(r.camp_id, r.course_id) AS id
              FROM public.feedback_rounds r
             WHERE EXISTS (SELECT 1 FROM public.feedback_answers a WHERE a.round_id = r.id)
        ), mine AS (
            SELECT o.kind, o.id, private.caller_feedback_access(o.kind, o.id) AS access
              FROM offers o
        ), stats AS (
            SELECT m.kind, m.id, m.access,
                   count(*) FILTER (WHERE a.hidden_at IS NULL)::INTEGER AS visible,
                   round(avg(a.score) FILTER (WHERE a.hidden_at IS NULL), 2) AS average,
                   count(*) FILTER (WHERE a.hidden_at IS NULL AND (s.seen_at IS NULL OR a.created_at > s.seen_at))::INTEGER AS fresh,
                   max(a.created_at) FILTER (WHERE a.hidden_at IS NULL) AS latest
              FROM mine m
              JOIN public.feedback_rounds r
                ON r.offer_kind = m.kind AND coalesce(r.camp_id, r.course_id) = m.id
              JOIN public.feedback_answers a ON a.round_id = r.id
              LEFT JOIN private.feedback_offer_reads s
                ON s.user_id = v_user AND s.offer_kind = m.kind AND s.offer_id = m.id
             WHERE m.access IN ('OWNER', 'COACH')
             GROUP BY m.kind, m.id, m.access
        )
        SELECT st.kind, st.id,
               CASE WHEN st.kind = 'CAMP'
                    THEN (SELECT c.title FROM public.camps c WHERE c.id = st.id)
                    ELSE (SELECT co.name FROM public.courses co WHERE co.id = st.id) END,
               st.visible, st.average, st.fresh, st.latest
          FROM stats st
         WHERE st.visible > 0 OR st.access = 'OWNER'
         ORDER BY st.fresh > 0 DESC, st.latest DESC NULLS LAST, st.id;
END;
$$;

CREATE FUNCTION public.mark_offer_feedback_seen(p_offer_kind TEXT, p_offer_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF p_offer_kind IS NULL OR p_offer_kind NOT IN ('CAMP', 'COURSE') OR p_offer_id IS NULL THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;
    IF private.caller_feedback_access(p_offer_kind, p_offer_id) IS NULL THEN
        RAISE EXCEPTION 'Nu ai acces la părerile acestei oferte.'
            USING ERRCODE = '42501', HINT = 'feedback_forbidden';
    END IF;
    INSERT INTO private.feedback_offer_reads (user_id, offer_kind, offer_id, seen_at)
    VALUES ((SELECT auth.uid()), p_offer_kind, p_offer_id, now())
    ON CONFLICT (user_id, offer_kind, offer_id)
    DO UPDATE SET seen_at = greatest(private.feedback_offer_reads.seen_at, EXCLUDED.seen_at);
END;
$$;

REVOKE ALL ON FUNCTION public.my_offer_feedback_summary(),
    public.mark_offer_feedback_seen(TEXT, UUID)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_offer_feedback_summary(),
    public.mark_offer_feedback_seen(TEXT, UUID)
    TO authenticated, service_role;
