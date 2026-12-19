BEGIN;
DO $$
DECLARE
    withdrawn UUID := public.test_id((SELECT 100 + i FROM public.test_cases WHERE kind = 'CAMP' AND label = 'cash paid'));
    organized UUID := public.test_id((SELECT 100 + i FROM public.test_cases WHERE kind = 'CAMP' AND label = 'card paid'));
BEGIN
    IF to_regclass('public.camp_cancellations') IS NULL THEN
        RETURN;
    END IF;
    EXECUTE 'INSERT INTO public.camp_cancellations (enrollment_id, cancelled_by, actor_role, reason,
            organizer_reason, retained_amount, retained_reason, retained_at, reopened_amount, reopened_reason, reopened_at)
        SELECT id, CASE child_id WHEN $1 THEN ''PARTICIPANT'' ELSE ''ORGANIZER'' END, ''ADMIN'', ''Anulat pentru Ana-Maria (Pop)'',
            ''Organizator: maria'', 1000, ''Cost materiale'', now(), 2000, ''Cost pentru Ana'', now()
        FROM public.enrollments WHERE child_id IN ($1, $2)' USING withdrawn, organized;
    PERFORM set_config('request.jwt.claim.sub', public.test_id(1)::TEXT, true);
    SET LOCAL ROLE authenticated;
    ASSERT public.delete_child_profile(withdrawn, true) ->> 'mode' = 'anonymized';
    ASSERT public.delete_child_profile(organized, true) ->> 'mode' = 'anonymized';
    RESET ROLE;
    EXECUTE 'DO $check$ BEGIN
        ASSERT (SELECT count(*) = 2 AND bool_and(reopened_reason IS NULL AND reopened_amount = 2000 AND reopened_at IS NOT NULL
            AND retained_reason = ''Cost materiale'' AND organizer_reason = ''Motiv șters odată cu profilul copilului.''
            AND reason IS NOT DISTINCT FROM CASE cancelled_by WHEN ''ORGANIZER'' THEN ''Motiv șters odată cu profilul copilului.'' END)
            FROM public.camp_cancellations);
    END $check$';
END $$;
ROLLBACK;
