BEGIN;
SET LOCAL "request.jwt.claim.sub" = 'c4ca4238-a0b9-2382-0dcc-509a6f75849b';
SET LOCAL ROLE authenticated;
DELETE FROM public.children WHERE id IN (SELECT public.test_id(100 + i) FROM public.test_cases WHERE label = 'cash paid');
RESET ROLE;
DO $$ BEGIN
    ASSERT NOT EXISTS (SELECT 1 FROM public.payments
        WHERE id IN (SELECT public.test_id(300 + i) FROM public.test_cases WHERE label = 'cash paid')),
        'Without the guard the collected payments are lost';
END $$;
ROLLBACK;
