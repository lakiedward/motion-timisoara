-- Parent feedback follow-up to PR #527: readable push text and a 4xx status for a round that is not the caller's.
-- Number 00179: 00178 is the highest number on master and no open PR holds a migration.
-- Builds on 00173 (feedback RPCs) and 00175 (feedback push payload); both are applied remotely.
--
-- 1. Push body. 00175 cut the offer name at 60 characters, so a long name could end in the middle of a word or
--    with a space before the question mark ("... pentru ?"). private.feedback_push_message now folds runs of
--    white space to one space and, when the name is longer than 60 characters, cuts it at the last whole word
--    within the first 60 characters, drops trailing spaces and punctuation, and adds "…". When that would keep
--    fewer than 30 characters (one very long word), it cuts at 59 characters instead. The result never has more
--    than 60 characters, so the body still fits the 200 UTF-16 units of dispatch-push, even for emoji. Names of
--    60 characters or less are unchanged. Everything else in the payload and the send-time recheck is unchanged.
-- 2. Not found status. submit_feedback_answer, dismiss_feedback_round, set_feedback_answer_hidden and
--    admin_delete_feedback_answer raised SQLSTATE P0002 for a round or answer the caller cannot reach (another
--    parent's round, an unknown id). PostgREST answers P0002 with HTTP 500. They now raise PT404, which
--    PostgREST answers with HTTP 404. Message and HINT (feedback_round_not_found, feedback_answer_not_found)
--    are unchanged, so the web app, which reads the HINT, shows the same text. No other branch changes.
-- Signatures, SECURITY DEFINER, search_path and privileges are unchanged (CREATE OR REPLACE keeps the grants),
-- so src/lib/database.types.ts does not change.

CREATE OR REPLACE FUNCTION private.feedback_push_message(p_event private.push_events, p_user UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.feedback_rounds; v_title TEXT; v_cut TEXT;
BEGIN
    SELECT * INTO v_round FROM public.feedback_rounds r
     WHERE r.id = p_event.source_id AND r.parent_id = p_user
       AND r.opens_at <= now() AND r.closes_at > now() AND r.dismissed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.feedback_answers a WHERE a.round_id = r.id);
    IF NOT FOUND OR NOT private.feedback_parent_enrolled(p_user, v_round.offer_kind, coalesce(v_round.camp_id, v_round.course_id)) THEN
        RETURN NULL;
    END IF;
    IF v_round.offer_kind = 'CAMP' THEN
        SELECT c.title INTO v_title FROM public.camps c WHERE c.id = v_round.camp_id;
    ELSE
        SELECT co.name INTO v_title FROM public.courses co WHERE co.id = v_round.course_id;
    END IF;
    v_title := btrim(regexp_replace(coalesce(v_title, ''), '[[:space:]]+', ' ', 'g'));
    IF char_length(v_title) > 60 THEN
        v_cut := substring(left(v_title, 60) FROM '^(.*[^[:space:]])[[:space:]]');
        IF v_cut IS NULL OR char_length(v_cut) < 30 THEN
            v_cut := left(v_title, 59);
        END IF;
        v_cut := regexp_replace(v_cut, '[[:space:],;:.!?(–—-]+$', '');
        v_title := CASE WHEN v_cut = '' THEN '' ELSE v_cut || '…' END;
    END IF;
    RETURN jsonb_build_object('eventId', p_event.id::TEXT, 'kind', 'feedback', 'entityId', v_round.id::TEXT,
        'path', '/account/pareri/' || v_round.id::TEXT,
        'title', 'Spune-ne părerea',
        'body', CASE WHEN v_round.offer_kind = 'CAMP'
            THEN CASE WHEN v_title = '' THEN 'Cum a fost tabăra?' ELSE 'Cum a fost tabăra ' || v_title || '?' END
            ELSE CASE WHEN v_title = '' THEN 'Cum merge cursul?' ELSE 'Cum merge cursul ' || v_title || '?' END
        END || ' Spune-ne în 1 minut.',
        'expiresAt', floor(extract(epoch FROM p_event.expires_at) * 1000)::BIGINT::TEXT);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_feedback_answer(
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
            USING ERRCODE = 'PT404', HINT = 'feedback_round_not_found';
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

CREATE OR REPLACE FUNCTION public.dismiss_feedback_round(p_round_id UUID)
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
            USING ERRCODE = 'PT404', HINT = 'feedback_round_not_found';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_feedback_answer_hidden(p_answer_id UUID, p_hidden BOOLEAN)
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
            USING ERRCODE = 'PT404', HINT = 'feedback_answer_not_found';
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

CREATE OR REPLACE FUNCTION public.admin_delete_feedback_answer(p_answer_id UUID)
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
            USING ERRCODE = 'PT404', HINT = 'feedback_answer_not_found';
    END IF;
    PERFORM private.write_admin_audit(auth.uid(), 'feedback_answer.delete', 'feedback_answers', p_answer_id,
        jsonb_build_object('offer_kind', v_round.offer_kind,
                           'offer_id', coalesce(v_round.camp_id, v_round.course_id),
                           'round_id', v_round.id));
END;
$$;
