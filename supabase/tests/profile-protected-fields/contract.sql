BEGIN;
DO $$
DECLARE actor INT; change TEXT; caller TEXT;
BEGIN
    FOR actor IN 1..4 LOOP
        ASSERT public.test_write(actor, 'authenticated', format('UPDATE public.profiles SET name = ''Nou'', phone = ''0700'' WHERE id = %L', public.test_id(actor))) = '1';
        FOREACH change IN ARRAY ARRAY['deleted_at = now()', 'email = ''alt@local.test''', 'role = ''ADMIN''', 'enabled = false',
            'is_test_account = true', 'created_at = now()', 'oauth_provider = ''x''', 'oauth_provider_id = ''x''',
            'avatar_url = ''https://example.com/x''', 'id = gen_random_uuid()', 'name = ''Alt'', deleted_at = now()'] LOOP
            ASSERT public.test_write(actor, 'authenticated', format('UPDATE public.profiles SET %s WHERE id = %L', change, public.test_id(actor))) = '42501',
                format('%s as %s', change, actor);
        END LOOP;
        ASSERT public.test_write(actor, 'authenticated', format('DELETE FROM public.profiles WHERE id = %L', public.test_id(1))) = '42501';
        ASSERT public.test_write(actor, 'authenticated', format('UPDATE public.profiles SET name = ''Altul'' WHERE id = %L', public.test_id(5)))
            = CASE WHEN actor = 4 THEN '1' ELSE '0' END;
    END LOOP;
    ASSERT public.test_write(5, 'authenticated', format('UPDATE public.profiles SET name = ''Oprit'' WHERE id = %L', public.test_id(5))) = '0';
    FOREACH caller IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        ASSERT public.test_write(6, caller, format('INSERT INTO public.profiles(id, email, name, role) VALUES (%L, ''a@local.test'', ''A'', ''ADMIN'')', public.test_id(6))) = '42501';
    END LOOP;
    ASSERT public.test_write(1, 'anon', 'UPDATE public.profiles SET name = ''x''') = '42501';
    ASSERT public.test_write(1, 'service_role', format('UPDATE public.profiles SET role = ''COACH'', enabled = true WHERE id = %L', public.test_id(5))) = '1';
    ASSERT (SELECT name = 'Nou' AND phone = '0700' AND role = 'PARENT' AND deleted_at IS NULL AND email = 'p1@local.test'
        FROM public.profiles WHERE id = public.test_id(1));

    INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES (public.test_id(7), 'p7@local.test', '{"name": "Cont nou"}');
    ASSERT (SELECT name = 'Cont nou' AND role = 'PARENT' FROM public.profiles WHERE id = public.test_id(7));

    INSERT INTO public.checkout_acceptances(user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256)
        VALUES (public.test_id(1), 'COURSE', public.test_id(10), ARRAY[public.test_id(11)], 'CASH', '1.4', repeat('a', 64));
    ASSERT public.test_write(1, 'authenticated', 'SELECT public.delete_my_account()') = '1';
    ASSERT (SELECT deleted_at IS NOT NULL AND name = 'Cont șters' FROM public.profiles WHERE id = public.test_id(1));
    ASSERT public.test_write(1, 'authenticated', format('UPDATE public.profiles SET name = ''Revenit'' WHERE id = %L', public.test_id(1))) = '0',
        'A deleted account wrote its name again';
END $$;
ROLLBACK;
\echo 'Profiles accept only the name and the phone from the account'
