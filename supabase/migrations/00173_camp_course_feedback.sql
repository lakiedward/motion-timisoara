-- Parent feedback for camps and courses, PR 1 (database).
-- Spec: docs/superpowers/specs/2026-12-15-camp-course-feedback.md (accepted by the owner on 2026-12-15).
--
-- Version 1 is private feedback for the organizer. Nothing here is public.
--
-- Tables
--   feedback_rounds   one prompt for one parent account on one offer. Rounds are per parent (parent_id),
--                     not per offer: the course cadence starts at each parent's 6th attended session,
--                     so a shared per-offer round cannot express it. Camp rounds have round_number = 1
--                     (one per parent per camp edition); course rounds count 1, 2, 3... per parent per course.
--                     The offer is stored as offer_kind plus camp_id or course_id (exactly one), so the
--                     cascades from camps/courses are real foreign keys. dismissed_at records "Nu acum".
--   feedback_answers  at most one answer per round and parent (unique), score 1-5, three optional texts
--                     (500 characters each, trimmed, empty becomes NULL), would_recommend for camps,
--                     hidden_at + hidden_by for the soft hide (owner or admin). No child id is stored; the enrollment only
--                     proves eligibility. A composite foreign key keeps answer.parent_id = round.parent_id.
--   Field use: camp  -> liked_text ("Ce a fost cel mai bine?"), change_text ("Ce ai schimba?"),
--                       would_recommend YES / NO / UNSURE ("Da / Nu / Nu știu");
--              course-> change_text ("Ce ai schimba în bine la acest curs?"),
--                       value_text ("Cum am putea adăuga mai multă valoare...").
--
-- Who may answer: an enabled, not deleted PARENT account with an ACTIVE enrollment in the offer, either
-- for one of its children or (camps only) as the adult participant. Checked when the round is created,
-- when it is listed and when the answer is submitted. Coaches, clubs and admins cannot answer.
--
-- When
--   Camp:   opens at 00:00 Europe/Bucharest on the day after camps.period_end, closes 14 days later
--           (00:00 of period_end + 15). The job creates the round on any run inside that window, so an
--           enrollment activated late or a missed run still gets the round with the same window.
--   Course: "attended sessions" for (parent P, course C) = the number of distinct course_occurrences of C,
--           already started, at which at least one child of P that currently holds an ACTIVE COURSE
--           enrollment in C is marked PRESENT in public.attendance. Several children at the same session
--           count once; ABSENT rows and other courses do not count. Round 1 opens on the first job run
--           where this number is >= 6; round n+1 opens on the first run at least 3 months after round n
--           opened, while P still has an ACTIVE enrollment in C and C is active. Each round stays open
--           14 days from the run that created it.
--
-- Readers
--   parent: own rounds and answers only (my_open_feedback_rounds, my_feedback_answers, table SELECT).
--   organizer of the offer (private.caller_feedback_access):
--     OWNER  = owner of the offer's club (CLUB account or a COACH who owns the club, 00169), or, for an
--              offer without a club, its coach (courses.coach_id / camps.coach_id). Can hide answers.
--     COACH  = assigned coach: courses.coach_id of a club course, or an accepted camp_coaches row.
--              Reads only.
--     ADMIN  = active ADMIN, reads everything, can hide and delete (both written to the admin audit log).
--   The organizer list includes the parent's name (owner decision 2). Unrelated accounts and anon get nothing.
--
-- Writes: clients have SELECT only (through RLS). Every write goes through the SECURITY DEFINER RPCs below
-- or the daily job.
--
-- Jobs (pg_cron, daily at 22:15 UTC = 00:15 or 01:15 in Bucharest): private.run_daily_feedback_jobs()
-- creates due rounds (idempotent; unique indexes plus ON CONFLICT DO NOTHING and an advisory lock) and
-- deletes answers older than 24 months and rounds closed more than 24 months ago.
--
-- GDPR: deleting the parent account deletes rounds and answers (ON DELETE CASCADE on profiles); the soft
-- deletion path of delete_my_account (profiles.deleted_at set) erases them through a trigger.
--
-- Push: not enqueued here. The spec puts the push event in PR 2 together with the parent screen it opens;
-- a push now would open a route that does not exist yet. No email in version 1.

CREATE TABLE public.feedback_rounds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_kind TEXT NOT NULL CHECK (offer_kind IN ('CAMP', 'COURSE')),
    camp_id UUID REFERENCES public.camps(id) ON DELETE CASCADE,
    course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE,
    parent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    round_number INTEGER NOT NULL CHECK (round_number BETWEEN 1 AND 1000),
    opens_at TIMESTAMPTZ NOT NULL,
    closes_at TIMESTAMPTZ NOT NULL,
    dismissed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT feedback_rounds_offer_ck CHECK (
        (offer_kind = 'CAMP' AND camp_id IS NOT NULL AND course_id IS NULL AND round_number = 1)
        OR (offer_kind = 'COURSE' AND course_id IS NOT NULL AND camp_id IS NULL)
    ),
    CONSTRAINT feedback_rounds_window_ck CHECK (closes_at > opens_at),
    CONSTRAINT feedback_rounds_id_parent_key UNIQUE (id, parent_id)
);
CREATE UNIQUE INDEX feedback_rounds_camp_parent_uidx
    ON public.feedback_rounds (camp_id, parent_id) WHERE offer_kind = 'CAMP';
CREATE UNIQUE INDEX feedback_rounds_course_parent_round_uidx
    ON public.feedback_rounds (course_id, parent_id, round_number) WHERE offer_kind = 'COURSE';
CREATE INDEX feedback_rounds_parent_closes_idx ON public.feedback_rounds (parent_id, closes_at);
CREATE INDEX feedback_rounds_closes_idx ON public.feedback_rounds (closes_at);

CREATE TABLE public.feedback_answers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id UUID NOT NULL,
    parent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
    liked_text TEXT CHECK (liked_text IS NULL OR char_length(liked_text) BETWEEN 1 AND 500),
    change_text TEXT CHECK (change_text IS NULL OR char_length(change_text) BETWEEN 1 AND 500),
    value_text TEXT CHECK (value_text IS NULL OR char_length(value_text) BETWEEN 1 AND 500),
    would_recommend TEXT CHECK (would_recommend IN ('YES', 'NO', 'UNSURE')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    hidden_at TIMESTAMPTZ,
    hidden_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    CONSTRAINT feedback_answers_hidden_by_check CHECK (hidden_by IS NULL OR hidden_at IS NOT NULL),
    CONSTRAINT feedback_answers_round_parent_key UNIQUE (round_id, parent_id),
    CONSTRAINT feedback_answers_round_fkey FOREIGN KEY (round_id, parent_id)
        REFERENCES public.feedback_rounds (id, parent_id) ON DELETE CASCADE
);
CREATE INDEX feedback_answers_parent_idx ON public.feedback_answers (parent_id);
CREATE INDEX feedback_answers_created_idx ON public.feedback_answers (created_at);

ALTER TABLE public.feedback_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feedback_rounds, public.feedback_answers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.feedback_rounds, public.feedback_answers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.feedback_rounds, public.feedback_answers TO service_role;

-- Access helpers -------------------------------------------------------------------------------------

CREATE FUNCTION private.caller_feedback_access(p_offer_kind TEXT, p_offer_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT CASE
        WHEN (SELECT auth.uid()) IS NULL OR NOT (SELECT private.caller_is_active()) THEN NULL
        WHEN (SELECT private.caller_is_active_admin()) THEN 'ADMIN'
        WHEN p_offer_kind = 'CAMP' THEN (
            SELECT CASE
                WHEN (c.club_id IS NOT NULL AND private.caller_owns_club(c.club_id))
                    OR (c.club_id IS NULL AND c.coach_id = (SELECT auth.uid())) THEN 'OWNER'
                WHEN EXISTS (
                    SELECT 1 FROM public.camp_coaches cc
                    JOIN public.coach_profiles cp ON cp.id = cc.coach_profile_id
                    WHERE cc.camp_id = c.id AND cc.status = 'accepted' AND cp.user_id = (SELECT auth.uid())
                ) THEN 'COACH'
            END
            FROM public.camps c WHERE c.id = p_offer_id
        )
        WHEN p_offer_kind = 'COURSE' THEN (
            SELECT CASE
                WHEN (co.club_id IS NOT NULL AND private.caller_owns_club(co.club_id))
                    OR (co.club_id IS NULL AND co.coach_id = (SELECT auth.uid())) THEN 'OWNER'
                WHEN co.coach_id = (SELECT auth.uid()) THEN 'COACH'
            END
            FROM public.courses co WHERE co.id = p_offer_id
        )
    END
$$;

CREATE FUNCTION private.feedback_row_visible(p_parent_id UUID, p_offer_kind TEXT, p_offer_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (p_parent_id = (SELECT auth.uid()) AND (SELECT private.caller_is_active()))
        OR private.caller_feedback_access(p_offer_kind, p_offer_id) IS NOT NULL
$$;

-- A hidden answer stays readable for its parent, the offer owner and admin; assigned coaches lose it.
CREATE FUNCTION private.feedback_answer_visible(p_parent_id UUID, p_offer_kind TEXT, p_offer_id UUID, p_hidden BOOLEAN)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (p_parent_id = (SELECT auth.uid()) AND (SELECT private.caller_is_active()))
        OR CASE private.caller_feedback_access(p_offer_kind, p_offer_id)
               WHEN 'OWNER' THEN true
               WHEN 'ADMIN' THEN true
               WHEN 'COACH' THEN NOT coalesce(p_hidden, false)
               ELSE false
           END
$$;

CREATE FUNCTION private.feedback_parent_enrolled(p_parent_id UUID, p_offer_kind TEXT, p_offer_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = p_parent_id AND p.role = 'PARENT' AND p.enabled AND p.deleted_at IS NULL
        )
        AND EXISTS (
            SELECT 1 FROM public.enrollments e
            LEFT JOIN public.children ch ON ch.id = e.child_id
            WHERE e.kind = p_offer_kind AND e.entity_id = p_offer_id AND e.status = 'ACTIVE'
              AND (ch.parent_id = p_parent_id OR (e.kind = 'CAMP' AND e.adult_profile_id = p_parent_id))
        )
$$;

CREATE FUNCTION private.require_feedback_parent()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := auth.uid();
BEGIN
    IF v_user IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = v_user AND p.role = 'PARENT' AND p.enabled AND p.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Doar părinții înscriși pot trimite o părere.'
            USING ERRCODE = '42501', HINT = 'feedback_parent_only';
    END IF;
    RETURN v_user;
END;
$$;

CREATE POLICY feedback_rounds_select ON public.feedback_rounds
    FOR SELECT TO authenticated
    USING (private.feedback_row_visible(parent_id, offer_kind, coalesce(camp_id, course_id)));

CREATE POLICY feedback_answers_select ON public.feedback_answers
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.feedback_rounds r
        WHERE r.id = round_id
          AND private.feedback_answer_visible(r.parent_id, r.offer_kind, coalesce(r.camp_id, r.course_id),
                                              feedback_answers.hidden_at IS NOT NULL)
    ));

-- Parent RPCs ----------------------------------------------------------------------------------------

CREATE FUNCTION public.my_open_feedback_rounds()
RETURNS TABLE (
    round_id UUID,
    offer_kind TEXT,
    offer_id UUID,
    offer_title TEXT,
    round_number INTEGER,
    opens_at TIMESTAMPTZ,
    closes_at TIMESTAMPTZ,
    child_names TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    v_user UUID := private.require_feedback_parent();
BEGIN
    RETURN QUERY
        SELECT r.id, r.offer_kind, coalesce(r.camp_id, r.course_id), coalesce(c.title, co.name),
               r.round_number, r.opens_at, r.closes_at,
               ARRAY(
                   SELECT ch.name FROM public.enrollments e
                   JOIN public.children ch ON ch.id = e.child_id
                   WHERE e.kind = r.offer_kind AND e.entity_id = coalesce(r.camp_id, r.course_id)
                     AND e.status = 'ACTIVE' AND ch.parent_id = v_user
                   ORDER BY ch.name
               )
          FROM public.feedback_rounds r
          LEFT JOIN public.camps c ON c.id = r.camp_id
          LEFT JOIN public.courses co ON co.id = r.course_id
         WHERE r.parent_id = v_user
           AND r.opens_at <= now() AND r.closes_at > now()
           AND r.dismissed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM public.feedback_answers a WHERE a.round_id = r.id)
           AND private.feedback_parent_enrolled(v_user, r.offer_kind, coalesce(r.camp_id, r.course_id))
         ORDER BY r.closes_at, r.id;
END;
$$;

CREATE FUNCTION public.submit_feedback_answer(
    p_round_id UUID,
    p_score INTEGER,
    p_liked_text TEXT DEFAULT NULL,
    p_change_text TEXT DEFAULT NULL,
    p_value_text TEXT DEFAULT NULL,
    p_would_recommend TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := private.require_feedback_parent();
    v_round public.feedback_rounds;
    v_liked TEXT := nullif(btrim(p_liked_text, E' \t\r\n'), '');
    v_change TEXT := nullif(btrim(p_change_text, E' \t\r\n'), '');
    v_value TEXT := nullif(btrim(p_value_text, E' \t\r\n'), '');
    v_id UUID;
BEGIN
    IF p_round_id IS NULL THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;
    SELECT * INTO v_round FROM public.feedback_rounds
     WHERE id = p_round_id AND parent_id = v_user
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nu am găsit acest formular de păreri.'
            USING ERRCODE = 'P0002', HINT = 'feedback_round_not_found';
    END IF;
    IF EXISTS (SELECT 1 FROM public.feedback_answers WHERE round_id = v_round.id) THEN
        RAISE EXCEPTION 'Ai trimis deja părerea pentru această perioadă.'
            USING ERRCODE = '23505', HINT = 'feedback_already_sent';
    END IF;
    IF v_round.opens_at > now() THEN
        RAISE EXCEPTION 'Formularul de păreri nu este încă deschis.'
            USING ERRCODE = 'P0001', HINT = 'feedback_not_open';
    END IF;
    IF v_round.closes_at <= now() THEN
        RAISE EXCEPTION 'Formularul de păreri s-a închis.'
            USING ERRCODE = 'P0001', HINT = 'feedback_closed';
    END IF;
    IF NOT private.feedback_parent_enrolled(v_user, v_round.offer_kind, coalesce(v_round.camp_id, v_round.course_id)) THEN
        RAISE EXCEPTION 'Nu mai ai o înscriere activă la această ofertă.'
            USING ERRCODE = '42501', HINT = 'feedback_not_enrolled';
    END IF;
    IF p_score IS NULL OR p_score NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Alege o notă de la 1 la 5.' USING ERRCODE = '22023', HINT = 'feedback_invalid_score';
    END IF;
    IF char_length(v_liked) > 500 OR char_length(v_change) > 500 OR char_length(v_value) > 500 THEN
        RAISE EXCEPTION 'Fiecare răspuns poate avea cel mult 500 de caractere.'
            USING ERRCODE = '22023', HINT = 'feedback_text_too_long';
    END IF;
    IF (p_would_recommend IS NOT NULL AND p_would_recommend NOT IN ('YES', 'NO', 'UNSURE'))
        OR (v_round.offer_kind = 'CAMP' AND v_value IS NOT NULL)
        OR (v_round.offer_kind = 'COURSE' AND (v_liked IS NOT NULL OR p_would_recommend IS NOT NULL)) THEN
        RAISE EXCEPTION 'Răspunsurile nu se potrivesc cu formularul.'
            USING ERRCODE = '22023', HINT = 'feedback_invalid_field';
    END IF;

    BEGIN
        INSERT INTO public.feedback_answers (round_id, parent_id, score, liked_text, change_text, value_text, would_recommend)
        VALUES (v_round.id, v_user, p_score, v_liked, v_change, v_value, p_would_recommend)
        RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'Ai trimis deja părerea pentru această perioadă.'
            USING ERRCODE = '23505', HINT = 'feedback_already_sent';
    END;
    RETURN v_id;
END;
$$;

CREATE FUNCTION public.dismiss_feedback_round(p_round_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := private.require_feedback_parent();
BEGIN
    UPDATE public.feedback_rounds
       SET dismissed_at = coalesce(dismissed_at, now())
     WHERE id = p_round_id AND parent_id = v_user;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nu am găsit acest formular de păreri.'
            USING ERRCODE = 'P0002', HINT = 'feedback_round_not_found';
    END IF;
END;
$$;

CREATE FUNCTION public.my_feedback_answers()
RETURNS TABLE (
    answer_id UUID,
    round_id UUID,
    offer_kind TEXT,
    offer_id UUID,
    offer_title TEXT,
    round_number INTEGER,
    score INTEGER,
    liked_text TEXT,
    change_text TEXT,
    value_text TEXT,
    would_recommend TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
    v_user UUID := private.require_feedback_parent();
BEGIN
    RETURN QUERY
        SELECT a.id, r.id, r.offer_kind, coalesce(r.camp_id, r.course_id), coalesce(c.title, co.name),
               r.round_number, a.score, a.liked_text, a.change_text, a.value_text, a.would_recommend, a.created_at
          FROM public.feedback_answers a
          JOIN public.feedback_rounds r ON r.id = a.round_id
          LEFT JOIN public.camps c ON c.id = r.camp_id
          LEFT JOIN public.courses co ON co.id = r.course_id
         WHERE a.parent_id = v_user
         ORDER BY a.created_at DESC, a.id DESC;
END;
$$;

-- Organizer RPCs -------------------------------------------------------------------------------------

CREATE FUNCTION public.list_offer_feedback(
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
        SELECT x.id, x.round_id, x.round_number, p.name, x.score, x.liked_text, x.change_text, x.value_text,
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

CREATE FUNCTION public.set_feedback_answer_hidden(p_answer_id UUID, p_hidden BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_round public.feedback_rounds;
    v_hidden_at TIMESTAMPTZ;
    v_access TEXT;
BEGIN
    IF p_answer_id IS NULL OR p_hidden IS NULL THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;
    SELECT a.hidden_at INTO v_hidden_at FROM public.feedback_answers a
     WHERE a.id = p_answer_id
       FOR UPDATE;
    SELECT r.* INTO v_round FROM public.feedback_answers a
      JOIN public.feedback_rounds r ON r.id = a.round_id
     WHERE a.id = p_answer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nu am găsit această părere.'
            USING ERRCODE = 'P0002', HINT = 'feedback_answer_not_found';
    END IF;
    v_access := private.caller_feedback_access(v_round.offer_kind, coalesce(v_round.camp_id, v_round.course_id));
    IF v_access IS NULL OR v_access NOT IN ('OWNER', 'ADMIN') THEN
        RAISE EXCEPTION 'Doar organizatorul poate ascunde o părere.'
            USING ERRCODE = '42501', HINT = 'feedback_forbidden';
    END IF;
    IF p_hidden = (v_hidden_at IS NOT NULL) THEN
        RETURN;
    END IF;
    UPDATE public.feedback_answers
       SET hidden_at = CASE WHEN p_hidden THEN now() ELSE NULL END,
           hidden_by = CASE WHEN p_hidden THEN auth.uid() ELSE NULL END
     WHERE id = p_answer_id;
    IF v_access = 'ADMIN' THEN
        PERFORM private.write_admin_audit(auth.uid(),
            CASE WHEN p_hidden THEN 'feedback_answer.hide' ELSE 'feedback_answer.unhide' END,
            'feedback_answers', p_answer_id,
            jsonb_build_object('offer_kind', v_round.offer_kind,
                               'offer_id', coalesce(v_round.camp_id, v_round.course_id),
                               'round_id', v_round.id));
    END IF;
END;
$$;

CREATE FUNCTION public.admin_delete_feedback_answer(p_answer_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_round public.feedback_rounds;
BEGIN
    IF NOT (SELECT private.caller_is_active_admin()) THEN
        RAISE EXCEPTION 'Doar administratorii pot șterge o părere.'
            USING ERRCODE = '42501', HINT = 'feedback_forbidden';
    END IF;
    SELECT r.* INTO v_round FROM public.feedback_answers a
      JOIN public.feedback_rounds r ON r.id = a.round_id
     WHERE a.id = p_answer_id;
    DELETE FROM public.feedback_answers WHERE id = p_answer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nu am găsit această părere.'
            USING ERRCODE = 'P0002', HINT = 'feedback_answer_not_found';
    END IF;
    PERFORM private.write_admin_audit(auth.uid(), 'feedback_answer.delete', 'feedback_answers', p_answer_id,
        jsonb_build_object('offer_kind', v_round.offer_kind,
                           'offer_id', coalesce(v_round.camp_id, v_round.course_id),
                           'round_id', v_round.id));
END;
$$;

-- Daily job ------------------------------------------------------------------------------------------

CREATE FUNCTION private.open_due_feedback_rounds()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_today DATE := (now() AT TIME ZONE 'Europe/Bucharest')::DATE;
    v_camps INTEGER;
    v_courses INTEGER;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('feedback-rounds-job', 0));

    INSERT INTO public.feedback_rounds (offer_kind, camp_id, parent_id, round_number, opens_at, closes_at)
    SELECT DISTINCT 'CAMP', c.id, pa.parent_id, 1,
           (c.period_end + 1)::TIMESTAMP AT TIME ZONE 'Europe/Bucharest',
           (c.period_end + 15)::TIMESTAMP AT TIME ZONE 'Europe/Bucharest'
      FROM public.camps c
      JOIN public.enrollments e ON e.kind = 'CAMP' AND e.entity_id = c.id AND e.status = 'ACTIVE'
      LEFT JOIN public.children ch ON ch.id = e.child_id
      CROSS JOIN LATERAL (SELECT coalesce(ch.parent_id, e.adult_profile_id) AS parent_id) pa
      JOIN public.profiles p ON p.id = pa.parent_id
     WHERE p.role = 'PARENT' AND p.enabled AND p.deleted_at IS NULL
       AND c.period_end + 1 <= v_today AND v_today < c.period_end + 15
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_camps = ROW_COUNT;

    WITH attended AS (
        SELECT o.course_id, ch.parent_id, count(DISTINCT o.id) AS sessions
          FROM public.enrollments e
          JOIN public.courses co ON co.id = e.entity_id AND co.active
          JOIN public.children ch ON ch.id = e.child_id
          JOIN public.profiles p ON p.id = ch.parent_id
          JOIN public.attendance a ON a.child_id = ch.id AND a.status = 'PRESENT'
          JOIN public.course_occurrences o ON o.id = a.occurrence_id AND o.course_id = co.id
         WHERE e.kind = 'COURSE' AND e.status = 'ACTIVE'
           AND p.role = 'PARENT' AND p.enabled AND p.deleted_at IS NULL
           AND o.starts_at <= now()
         GROUP BY o.course_id, ch.parent_id
    ), latest AS (
        SELECT r.course_id, r.parent_id, max(r.round_number) AS round_number, max(r.opens_at) AS opened_at
          FROM public.feedback_rounds r
         WHERE r.offer_kind = 'COURSE'
         GROUP BY r.course_id, r.parent_id
    )
    INSERT INTO public.feedback_rounds (offer_kind, course_id, parent_id, round_number, opens_at, closes_at)
    SELECT 'COURSE', at.course_id, at.parent_id, coalesce(l.round_number, 0) + 1, now(), now() + INTERVAL '14 days'
      FROM attended at
      LEFT JOIN latest l ON l.course_id = at.course_id AND l.parent_id = at.parent_id
     WHERE at.sessions >= 6
       AND (l.round_number IS NULL OR l.opened_at + INTERVAL '3 months' <= now())
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_courses = ROW_COUNT;

    RETURN v_camps + v_courses;
END;
$$;

CREATE FUNCTION private.purge_expired_feedback()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_answers INTEGER;
    v_rounds INTEGER;
BEGIN
    DELETE FROM public.feedback_answers WHERE created_at < now() - INTERVAL '24 months';
    GET DIAGNOSTICS v_answers = ROW_COUNT;
    DELETE FROM public.feedback_rounds WHERE closes_at < now() - INTERVAL '24 months';
    GET DIAGNOSTICS v_rounds = ROW_COUNT;
    RETURN v_answers + v_rounds;
END;
$$;

CREATE FUNCTION private.run_daily_feedback_jobs()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM private.purge_expired_feedback();
    PERFORM private.open_due_feedback_rounds();
END;
$$;

-- Account soft deletion (delete_my_account keeps a placeholder profile when payments or attendance
-- must be retained). Feedback belongs to the parent and is erased at that point.
CREATE FUNCTION private.erase_feedback_of_deleted_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    DELETE FROM public.feedback_rounds WHERE parent_id = NEW.id;
    RETURN NULL;
END;
$$;
CREATE TRIGGER profiles_erase_feedback
    AFTER UPDATE OF deleted_at ON public.profiles
    FOR EACH ROW
    WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.erase_feedback_of_deleted_profile();

-- Grants ---------------------------------------------------------------------------------------------

REVOKE ALL ON FUNCTION private.caller_feedback_access(TEXT, UUID),
    private.feedback_row_visible(UUID, TEXT, UUID),
    private.feedback_answer_visible(UUID, TEXT, UUID, BOOLEAN),
    private.feedback_parent_enrolled(UUID, TEXT, UUID),
    private.require_feedback_parent(),
    private.open_due_feedback_rounds(),
    private.purge_expired_feedback(),
    private.run_daily_feedback_jobs(),
    private.erase_feedback_of_deleted_profile()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.feedback_row_visible(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.feedback_answer_visible(UUID, TEXT, UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION private.run_daily_feedback_jobs() TO service_role;

REVOKE ALL ON FUNCTION public.my_open_feedback_rounds(),
    public.submit_feedback_answer(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT),
    public.dismiss_feedback_round(UUID),
    public.my_feedback_answers(),
    public.list_offer_feedback(TEXT, UUID, BOOLEAN),
    public.set_feedback_answer_hidden(UUID, BOOLEAN),
    public.admin_delete_feedback_answer(UUID)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_open_feedback_rounds(),
    public.submit_feedback_answer(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT),
    public.dismiss_feedback_round(UUID),
    public.my_feedback_answers(),
    public.list_offer_feedback(TEXT, UUID, BOOLEAN),
    public.set_feedback_answer_hidden(UUID, BOOLEAN),
    public.admin_delete_feedback_answer(UUID)
    TO authenticated;

-- Schedule -------------------------------------------------------------------------------------------

SELECT cron.unschedule('feedback-rounds-daily')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'feedback-rounds-daily');

-- 22:15 UTC is 00:15 (winter) or 01:15 (summer) in Bucharest, right after the camp day changes.
SELECT cron.schedule(
    'feedback-rounds-daily',
    '15 22 * * *',
    $cron$SELECT private.run_daily_feedback_jobs();$cron$
);

NOTIFY pgrst, 'reload schema';
