SET session_replication_role = replica;
INSERT INTO auth.users(id, email) VALUES (public.test_id(4), 'p4@local.test');
INSERT INTO public.profiles(id, email, name, role, enabled) VALUES (public.test_id(4), 'p4@local.test', 'Antrenor', 'COACH', true);
INSERT INTO public.courses(id, name, sport_id, coach_id, location_id, active)
VALUES (public.test_id(10), 'Curs', public.test_id(5), public.test_id(4), public.test_id(6), true);
INSERT INTO public.activities(id, name, sport_id, coach_id, location_id, activity_date, start_time, end_time)
VALUES (public.test_id(10), 'Activitate', public.test_id(5), public.test_id(4), public.test_id(6), current_date + 2, '10:00', '11:00');
INSERT INTO public.camps(id, title, slug, period_start, period_end, coach_id)
VALUES (public.test_id(10), 'Tabără', 'tabara', current_date + 2, current_date + 5, public.test_id(4));
INSERT INTO public.competitions(id, title, slug, description, coach_id, location_text, registration_deadline_at, start_at, end_at)
VALUES (public.test_id(10), 'Concurs', 'concurs', 'Concurs', public.test_id(4), 'Munte', now() + INTERVAL '1 day', now() + INTERVAL '2 days', now() + INTERVAL '3 days');
UPDATE public.children SET name = 'Ana-Maria (Pop)', level = 'x', allergies = 'x', emergency_contact_name = 'x',
    emergency_phone = 'x', gdpr_consent_at = now(), secondary_contact_name = 'x', secondary_phone = 'x',
    tshirt_size = 'x', photo_storage_path = 'x', photo_consent = true, pickup_persons = 'x', swim_level = 'yes',
    medical_notes = 'x', dietary_restrictions = 'x', health_consent_at = now(), health_consent_version = '1.0';
INSERT INTO public.child_consent_events(child_id, parent_id, kind, action, text_version)
SELECT id, parent_id, 'HEALTH', 'GIVEN', '1.0' FROM public.children;
INSERT INTO public.child_health_pending(child_id, parent_id, allergies, delete_after)
SELECT id, parent_id, 'x', now() + INTERVAL '1 day' FROM public.children;
UPDATE public.attendance SET note = 'Ana-Maria a plâns';
UPDATE public.payments SET client_secret = 'secret' WHERE gateway_txn_id IS NOT NULL;
UPDATE public.payment_refunds SET description_snapshot = 'CAMP · Ana Veche',
    reason = 'Renunțare ana-maria (pop), prietena Anamaria', payer_snapshot = 'Nume 1';
SET session_replication_role = origin;
