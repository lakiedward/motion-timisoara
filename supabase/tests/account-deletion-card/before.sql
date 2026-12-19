BEGIN;
DO $$
DECLARE i INT;
BEGIN
    FOR i IN 1..7 LOOP
        SET LOCAL ROLE authenticated;
        PERFORM public.test_delete(i);
        SET LOCAL ROLE service_role;
        BEGIN
            PERFORM public.test_stripe(i);
            RAISE EXCEPTION 'The late card payment was recorded' USING ERRCODE = 'XX000';
        EXCEPTION WHEN no_data_found THEN NULL;
        END;
        ASSERT public.test_state(i) IS NULL;
        RESET ROLE;
    END LOOP;
END $$;
ROLLBACK;
