-- Parent feedback follow-up to PR #536: a lost word in the push body and a real state for a form opened by link.
-- Number 00184: 00181 is the highest number on master and open PRs #541 and #542 hold 00182 and 00183.
-- Builds on 00173 (feedback tables and parent RPCs) and 00179 (push body cut).
--
-- 1. Push body. 00179 looked for the last space inside the first 60 characters of a long offer name, so when the
--    61st character was a space the whole 60th-character word was dropped ("... si ciclism" lost "mare").
--    private.feedback_push_message now looks inside the first 61 characters: a space at position 61 keeps the
--    first 60 characters whole. The cut text still has at most 60 characters, the 30-character minimum, the
--    59-character fallback, the punctuation strip and "…" are unchanged, so the body still fits dispatch-push.
-- 2. Form state. /account/pareri/<round> opened directly showed a neutral text for any round that was not in
--    my_open_feedback_rounds, without asking the server why. public.my_feedback_round_state(p_round_id) returns
--    the state of one round of the calling parent: 'answered', 'not_open', 'closed', 'not_enrolled', 'dismissed'
--    or 'open', checked in that order with the same rules as my_open_feedback_rounds and submit_feedback_answer.
--    A round of another parent and an unknown id raise PT404 with HINT feedback_round_not_found (HTTP 404), the
--    same answer for both, so the call does not tell whether another parent's round exists. A null id raises
--    22023 invalid_request; a caller that is not an enabled parent gets 42501 feedback_parent_only.
-- feedback_push_message keeps its signature, SECURITY DEFINER, search_path and privileges. The new function is
-- added to src/lib/database.types.ts.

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
        v_cut := substring(left(v_title, 61) FROM '^(.*[^[:space:]])[[:space:]]');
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

CREATE FUNCTION public.my_feedback_round_state(p_round_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := private.require_feedback_parent();
    v_round public.feedback_rounds;
BEGIN
    IF p_round_id IS NULL THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;
    SELECT * INTO v_round FROM public.feedback_rounds WHERE id = p_round_id AND parent_id = v_user;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nu am găsit acest formular de păreri.'
            USING ERRCODE = 'PT404', HINT = 'feedback_round_not_found';
    END IF;
    IF EXISTS (SELECT 1 FROM public.feedback_answers a WHERE a.round_id = v_round.id) THEN
        RETURN 'answered';
    END IF;
    IF v_round.opens_at > now() THEN
        RETURN 'not_open';
    END IF;
    IF v_round.closes_at <= now() THEN
        RETURN 'closed';
    END IF;
    IF NOT private.feedback_parent_enrolled(v_user, v_round.offer_kind, coalesce(v_round.camp_id, v_round.course_id)) THEN
        RETURN 'not_enrolled';
    END IF;
    IF v_round.dismissed_at IS NOT NULL THEN
        RETURN 'dismissed';
    END IF;
    RETURN 'open';
END;
$$;

REVOKE ALL ON FUNCTION public.my_feedback_round_state(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_feedback_round_state(UUID) TO authenticated;
