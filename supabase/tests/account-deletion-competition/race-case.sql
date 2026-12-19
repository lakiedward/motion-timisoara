BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO auth.users(id, email) VALUES (public.test_id(:person), 'person' || :person || '@local.test');
INSERT INTO public.profiles(id, email, name, role, enabled)
VALUES (public.test_id(:person), 'person' || :person || '@local.test', 'Nume', 'PARENT', true);
INSERT INTO public.children(id, parent_id, name, birth_date)
VALUES (public.test_id(1000 + :person), public.test_id(:person), 'Copil', DATE '2016-05-17');
UPDATE public.competitions SET start_at = now() + INTERVAL '2 days', end_at = now() + INTERVAL '3 days',
    registration_deadline_at = now() + INTERVAL '1 day';
SET LOCAL session_replication_role = origin;
SET LOCAL ROLE service_role;
SELECT public.test_enroll(public.test_id(:person),
    public.test_quote(:adult, public.test_id(CASE WHEN :adult THEN 0 ELSE 1000 END + :person), 5000, DATE '1983-04-19'),
    'CARD', true) AS enrollment \gset
SELECT id FROM public.payments WHERE enrollment_id = :'enrollment';
COMMIT;
