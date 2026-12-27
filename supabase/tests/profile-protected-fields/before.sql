BEGIN;
DO $$ BEGIN
    ASSERT public.test_write(1, 'authenticated', format('UPDATE public.profiles SET deleted_at = now() WHERE id = %L', public.test_id(1))) = '1',
        'Before 00221 an account can mark itself deleted';
    ASSERT public.test_write(6, 'authenticated', format('INSERT INTO public.profiles(id, email, name, role) VALUES (%L, ''a@local.test'', ''A'', ''ADMIN'')', public.test_id(6))) = '1',
        'Before 00221 an account without a profile can create itself as administrator';
END $$;
ROLLBACK;
