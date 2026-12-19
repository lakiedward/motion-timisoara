CREATE OR REPLACE FUNCTION pg_temp.reasons_to_check()
RETURNS TABLE (source TEXT, row_id UUID, field TEXT, finding TEXT, reason TEXT)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_texts TEXT := 'SELECT ''payment_refunds'' AS source, refund.id AS row_id, ''reason'' AS field,
            payment.enrollment_id, refund.reason
        FROM public.payment_refunds refund JOIN public.payments payment ON payment.id = refund.payment_id';
BEGIN
    IF to_regclass('public.camp_cancellations') IS NOT NULL THEN
        v_texts := v_texts || ' UNION ALL SELECT ''camp_cancellations'', cancellation.enrollment_id, written.field,
                cancellation.enrollment_id, written.reason
            FROM public.camp_cancellations cancellation
            CROSS JOIN LATERAL (VALUES (''reason'', cancellation.reason),
                (''organizer_reason'', cancellation.organizer_reason),
                (''retained_reason'', cancellation.retained_reason),
                (''reopened_reason'', cancellation.reopened_reason)) AS written(field, reason)';
    END IF;
    RETURN QUERY EXECUTE 'WITH written AS (' || v_texts || '), people AS (
        SELECT written.*, concat_ws('' '', child.name, profile.name) AS names,
            profile.deleted_at IS NOT NULL OR child.name = ''Copil șters'' AS erased
        FROM written JOIN public.enrollments enrollment ON enrollment.id = written.enrollment_id
        LEFT JOIN public.children child ON child.id = enrollment.child_id
        LEFT JOIN public.profiles profile ON profile.id = coalesce(child.parent_id, enrollment.adult_profile_id)
        WHERE written.reason IS NOT NULL AND written.reason <> ''Motiv șters odată cu profilul copilului.''
    ), folded AS (
        SELECT people.*,
            regexp_split_to_array(regexp_replace(lower(normalize(people.reason, NFD)), ''[\u0300-\u036f]'', '''', ''g''), ''[^[:alnum:]]+'') AS reason_words,
            regexp_split_to_array(regexp_replace(lower(normalize(people.names, NFD)), ''[\u0300-\u036f]'', '''', ''g''), ''[^[:alnum:]]+'') AS name_words
        FROM people
    )
    SELECT folded.source, folded.row_id, folded.field,
        CASE WHEN folded.erased THEN ''date șterse, de citit'' ELSE ''conține numele'' END, folded.reason
    FROM folded
    WHERE folded.erased OR EXISTS (SELECT 1 FROM unnest(folded.name_words) AS part
        WHERE char_length(part) >= 3 AND part = ANY (folded.reason_words))
    ORDER BY 4, 1, 3, 2';
END;
$$;

SELECT finding, source, field, count(*) FROM pg_temp.reasons_to_check() GROUP BY finding, source, field ORDER BY 1, 2, 3;
