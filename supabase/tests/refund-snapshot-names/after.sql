DO $$ BEGIN
    ASSERT public.test_names(7) = '-/CAMP', public.test_names(7);
    ASSERT (SELECT payer_snapshot IS NULL AND description_snapshot = 'CAMP' FROM public.payment_refunds WHERE id = public.test_id(601));
END $$;
