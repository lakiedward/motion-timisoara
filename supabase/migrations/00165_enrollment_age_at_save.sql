-- Replace only the age check in 00149, preserving the locked reads, payment
-- handling and function grants. Stop if the expected age check has changed.

DO $migration$
DECLARE
    v_source TEXT := pg_catalog.pg_get_functiondef(
        'public.save_enrollment_batch(uuid,text,uuid,text,jsonb,jsonb)'::REGPROCEDURE);
    v_previous TEXT := $previous$            IF p_kind = 'COURSE' AND (
                extract(year FROM age(current_date, v_child.birth_date)) < (v_offer->>'age_from')::INTEGER
                OR extract(year FROM age(current_date, v_child.birth_date)) > (v_offer->>'age_to')::INTEGER) THEN
                RAISE EXCEPTION 'Vârsta copilului nu corespunde cursului.' USING ERRCODE = '23514';
            END IF;$previous$;
    v_replacement TEXT := $replacement$            IF p_kind IN ('COURSE', 'ACTIVITY') THEN
                DECLARE
                    v_today DATE := (statement_timestamp() AT TIME ZONE 'Europe/Bucharest')::DATE;
                    v_age INTEGER;
                    v_min INTEGER := COALESCE((v_offer->>'age_from')::INTEGER, 0);
                    v_max INTEGER := LEAST(COALESCE((v_offer->>'age_to')::INTEGER, 25), 25);
                BEGIN
                    IF v_child.birth_date IS NULL OR NOT isfinite(v_child.birth_date) OR v_child.birth_date > v_today THEN
                        RAISE EXCEPTION 'Data nașterii pentru % lipsește sau nu este validă.', v_child.name
                            USING ERRCODE = '23514', DETAIL = 'ENROLLMENT_AGE';
                    END IF;
                    v_age := extract(year FROM age(v_today, v_child.birth_date));
                    IF v_age < v_min THEN
                        RAISE EXCEPTION 'Vârsta minimă pentru % este de % %.', v_child.name, v_min,
                            CASE WHEN v_min >= 20 THEN 'de ani' ELSE 'ani' END
                            USING ERRCODE = '23514', DETAIL = 'ENROLLMENT_AGE';
                    END IF;
                    IF v_age > v_max THEN
                        RAISE EXCEPTION 'Vârsta maximă pentru % este de % %.', v_child.name, v_max,
                            CASE WHEN v_max >= 20 THEN 'de ani' ELSE 'ani' END
                            USING ERRCODE = '23514', DETAIL = 'ENROLLMENT_AGE';
                    END IF;
                END;
            END IF;$replacement$;
BEGIN
    v_source := replace(v_source, E'\r\n', E'\n');
    v_previous := replace(v_previous, E'\r\n', E'\n');
    v_replacement := replace(v_replacement, E'\r\n', E'\n');
    IF strpos(v_source, v_previous) = 0 THEN
        RAISE EXCEPTION 'Unexpected save_enrollment_batch age check; reconcile the deployed function before applying 00165';
    END IF;
    EXECUTE replace(v_source, v_previous, v_replacement);
END;
$migration$;
