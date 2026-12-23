DO $$
DECLARE
    v_function REGPROCEDURE;
    v_previous REGPROCEDURE;
    v_source TEXT;
    v_source_md5 TEXT;
    v_old TEXT;
    v_new TEXT;
BEGIN
    FOR v_function, v_source_md5, v_old, v_new IN
        SELECT signature, source_md5, old_text, new_text FROM (VALUES
            (1, 'public.record_attendance_transaction(uuid,jsonb)'::REGPROCEDURE, '18ac33e38b4206fd9309e4b357571fc8',
$old$        RETURN v_receipt.result;
$old$,
$new$        IF NOT v_bulk THEN
            SELECT name INTO v_name FROM public.children
                WHERE (v_qr IS NOT NULL AND qr_token = v_qr)
                    OR (v_qr IS NULL AND id = (p_payload->>'childId')::UUID);
        END IF;
        RETURN v_receipt.result || jsonb_strip_nulls(jsonb_build_object('childName', v_name));
$new$),
            (2, 'public.record_attendance_transaction(uuid,jsonb)'::REGPROCEDURE, '18ac33e38b4206fd9309e4b357571fc8',
$old$    IF NOT v_bulk THEN
        v_result := v_result || jsonb_build_object('childName', v_name);
    END IF;
    INSERT INTO public.attendance_operations (actor_id, request_id, payload_hash, result)
        VALUES (p_actor_id, v_request, v_hash, v_result);
$old$,
$new$    INSERT INTO public.attendance_operations (actor_id, request_id, payload_hash, result)
        VALUES (p_actor_id, v_request, v_hash, v_result);
    IF NOT v_bulk THEN
        v_result := v_result || jsonb_build_object('childName', v_name);
    END IF;
$new$),
            (3, 'public.entrance_checkin(text,uuid,uuid,uuid)'::REGPROCEDURE, '19ad59bf2577a5a01e93a16d4e13ce37',
$old$    v_result JSONB;
$old$,
$new$    v_result JSONB;
    v_display JSONB;
$new$),
            (4, 'public.entrance_checkin(text,uuid,uuid,uuid)'::REGPROCEDURE, '19ad59bf2577a5a01e93a16d4e13ce37',
$old$    SELECT * INTO v_receipt FROM public.attendance_operations
$old$,
$new$    v_display := jsonb_build_object('occurrenceId', p_occurrence_id, 'childId', p_child_id,
        'childName', v_child_name, 'courseName', v_course_name, 'startsAt', v_starts);
    SELECT * INTO v_receipt FROM public.attendance_operations
$new$),
            (5, 'public.entrance_checkin(text,uuid,uuid,uuid)'::REGPROCEDURE, '19ad59bf2577a5a01e93a16d4e13ce37',
$old$        RETURN v_receipt.result;
$old$,
$new$        RETURN v_receipt.result || v_display;
$new$),
            (6, 'public.entrance_checkin(text,uuid,uuid,uuid)'::REGPROCEDURE, '19ad59bf2577a5a01e93a16d4e13ce37',
$old$        'occurrenceId', p_occurrence_id, 'childId', p_child_id,
        'childName', v_child_name, 'courseName', v_course_name, 'startsAt', v_starts,
$old$, ''),
            (7, 'public.entrance_checkin(text,uuid,uuid,uuid)'::REGPROCEDURE, '19ad59bf2577a5a01e93a16d4e13ce37',
$old$    RETURN v_result;
$old$,
$new$    RETURN v_result || v_display;
$new$)
        ) AS replacements(step, signature, source_md5, old_text, new_text)
        ORDER BY step
    LOOP
        IF v_previous IS DISTINCT FROM v_function THEN
            IF v_previous IS NOT NULL THEN
                EXECUTE v_source;
            END IF;
            SELECT pg_catalog.pg_get_functiondef(oid) INTO v_source
            FROM pg_catalog.pg_proc
            WHERE oid = v_function AND pg_catalog.md5(prosrc) = v_source_md5;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unexpected attendance function source for %', v_function;
            END IF;
            v_previous := v_function;
        END IF;
        IF strpos(v_source, v_old) = 0 OR length(v_source) - length(replace(v_source, v_old, '')) <> length(v_old) THEN
            RAISE EXCEPTION 'Unexpected attendance receipt definition for %', v_function;
        END IF;
        v_source := replace(v_source, v_old, v_new);
    END LOOP;
    EXECUTE v_source;
END
$$;

ALTER TABLE public.attendance_operations ADD CONSTRAINT attendance_operations_no_child_details_ck
    CHECK (NOT result ?| ARRAY['childName', 'childId', 'courseName', 'occurrenceId', 'startsAt']) NOT VALID;
UPDATE public.attendance_operations
    SET result = result - ARRAY['childName', 'childId', 'courseName', 'occurrenceId', 'startsAt']
    WHERE result ?| ARRAY['childName', 'childId', 'courseName', 'occurrenceId', 'startsAt'];
ALTER TABLE public.attendance_operations VALIDATE CONSTRAINT attendance_operations_no_child_details_ck;

CREATE INDEX attendance_operations_created_idx ON public.attendance_operations (created_at);

CREATE FUNCTION private.purge_attendance_operations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_deleted INTEGER;
BEGIN
    DELETE FROM public.attendance_operations WHERE created_at < now() - INTERVAL '30 days';
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;
REVOKE ALL ON FUNCTION private.purge_attendance_operations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.purge_attendance_operations() TO service_role;

SELECT private.purge_attendance_operations();

SELECT cron.unschedule('attendance-operations-daily')
WHERE EXISTS (SELECT FROM cron.job WHERE jobname = 'attendance-operations-daily');
SELECT cron.schedule(
    'attendance-operations-daily',
    '20 22 * * *',
    $cron$SELECT private.purge_attendance_operations();$cron$
);

NOTIFY pgrst, 'reload schema';
