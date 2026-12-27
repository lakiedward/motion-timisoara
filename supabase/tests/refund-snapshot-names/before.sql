DO $$ BEGIN
    ASSERT public.test_names(1) = 'Părinte 1/COURSE · Copil 1', public.test_names(1);
    ASSERT public.test_names(2) = 'Părinte 2/ACTIVITY · Copil 2', public.test_names(2);
END $$;
BEGIN;
DO $$ BEGIN PERFORM public.test_delete(7); END $$;
COMMIT;
DO $$ BEGIN ASSERT public.test_names(7) = 'Părinte 7/CAMP · Copil 7', public.test_names(7); END $$;
INSERT INTO public.payment_refunds(id, method, amount, reason, status, origin, payer_snapshot, description_snapshot)
VALUES (public.test_id(601), 'CASH', 1000, 'Renunțare', 'succeeded', 'ADMIN', 'Părinte 99', 'CAMP · Copil 99');
