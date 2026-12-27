BEGIN;
DO $$
DECLARE i INT;
BEGIN
    FOREACH i IN ARRAY ARRAY[1, 2, 3, 4, 5, 6, 7, 14, 15] LOOP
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
