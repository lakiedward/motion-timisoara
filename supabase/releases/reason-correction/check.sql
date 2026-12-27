CREATE OR REPLACE FUNCTION pg_temp.written_reasons()
RETURNS TABLE (finding TEXT, source TEXT, row_id UUID, field TEXT, reason TEXT,
    payment_id UUID, enrollment_id UUID, profile_id UUID, amount BIGINT, written_at TIMESTAMPTZ)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_texts TEXT := 'SELECT ''payment_refunds'' AS source, refund.id AS row_id, ''reason'' AS field, refund.reason,
            refund.payment_id, payment.enrollment_id, refund.amount, refund.created_at AS written_at
        FROM public.payment_refunds refund LEFT JOIN public.payments payment ON payment.id = refund.payment_id
        WHERE refund.subscription_invoice_id IS NULL
          AND coalesce(refund.description_snapshot, '''') NOT LIKE ''Abonament%''';
BEGIN
    IF to_regclass('public.camp_cancellations') IS NOT NULL THEN
        v_texts := v_texts || ' UNION ALL SELECT ''camp_cancellations'', cancellation.enrollment_id, written.field,
                written.reason, NULL, cancellation.enrollment_id, NULL, cancellation.cancelled_at
            FROM public.camp_cancellations cancellation
            CROSS JOIN LATERAL (VALUES (''reason'', cancellation.reason),
                (''organizer_reason'', cancellation.organizer_reason),
                (''retained_reason'', cancellation.retained_reason),
                (''reopened_reason'', cancellation.reopened_reason)) AS written(field, reason)';
    END IF;
    RETURN QUERY EXECUTE 'WITH written AS (' || v_texts || '), people AS (
        SELECT written.*, profile.id AS profile_id, concat_ws('' '', child.name, profile.name) AS names,
            profile.deleted_at IS NOT NULL OR child.name = ''Copil șters'' AS erased
        FROM written LEFT JOIN public.enrollments enrollment ON enrollment.id = written.enrollment_id
        LEFT JOIN public.children child ON child.id = enrollment.child_id
        LEFT JOIN public.profiles profile ON profile.id = coalesce(child.parent_id, enrollment.adult_profile_id)
        WHERE written.reason IS NOT NULL AND written.reason <> ''Motiv șters odată cu profilul copilului.''
    ), folded AS (
        SELECT people.*,
            regexp_split_to_array(regexp_replace(lower(normalize(people.reason, NFD)), ''[\u0300-\u036f]'', '''', ''g''), ''[^[:alnum:]]+'') AS reason_words,
            regexp_split_to_array(regexp_replace(lower(normalize(people.names, NFD)), ''[\u0300-\u036f]'', '''', ''g''), ''[^[:alnum:]]+'') AS name_words
        FROM people
    )
    SELECT CASE
            WHEN folded.profile_id IS NULL THEN ''2. plata sau persoana lipsește, de citit''
            WHEN folded.erased THEN ''3. date șterse, de citit''
            WHEN EXISTS (SELECT 1 FROM unnest(folded.name_words) AS part
                WHERE char_length(part) >= 3 AND part = ANY (folded.reason_words)) THEN ''1. conține numele''
            ELSE ''4. restul motivelor, de citit'' END,
        folded.source, folded.row_id, folded.field, folded.reason, folded.payment_id, folded.enrollment_id,
        folded.profile_id, folded.amount, folded.written_at
    FROM folded ORDER BY 1, 10, 2, 4';
END;
$$;

SELECT finding, source, field, count(*) FROM pg_temp.written_reasons() GROUP BY finding, source, field ORDER BY 1, 2, 3;
