SET session_replication_role = replica;
INSERT INTO auth.users(id, email) VALUES (public.test_id(:person), 'person' || :person || '@local.test');
INSERT INTO public.profiles(id, email, name, role, enabled)
VALUES (public.test_id(:person), 'person' || :person || '@local.test', 'Nume', 'PARENT', true);
WITH family AS (
    SELECT n, public.test_id(:person * 100 + n) AS id, row_number() OVER (ORDER BY public.test_id(:person * 100 + n)) AS position
    FROM generate_series(1, 2) n
), child AS (
    INSERT INTO public.children(id, parent_id, name, birth_date)
    SELECT id, public.test_id(:person), 'Copil', DATE '2016-05-17' FROM family
), enrollment AS (
    INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
    SELECT id, 'COURSE', public.test_id(1), id, 'ACTIVE' FROM family
), payment AS (
    INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id)
    SELECT id, id, 'CARD', 5000, 'RON', 'SUCCEEDED', 'pi_family' || :person FROM family
)
INSERT INTO public.payment_refunds(payment_id, method, amount, reason, status, origin, stripe_refund_id, created_at)
SELECT id, 'CARD', 5000, 'Motiv test', 'pending', 'STRIPE', 're_family' || :person, now() + :direction * position * INTERVAL '1 second'
FROM family;
