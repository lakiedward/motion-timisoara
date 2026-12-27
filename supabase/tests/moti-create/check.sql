BEGIN;
CREATE FUNCTION pg_temp.u(i int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(i::text)::uuid $$;
CREATE FUNCTION pg_temp.request_key(age interval DEFAULT interval '0') RETURNS uuid
LANGUAGE sql AS $$
 SELECT (lpad(to_hex(floor(extract(epoch FROM now()-age)*1000)::bigint),12,'0') ||
    '7'||substr(replace(gen_random_uuid()::text,'-',''),14))::uuid
$$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT pg_temp.u(i),i||'@local.test' FROM generate_series(1,3)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB']) WITH ORDINALITY t(r,i);
INSERT INTO public.coach_profiles(id,user_id) VALUES(pg_temp.u(7),pg_temp.u(2));
INSERT INTO public.clubs(id,name,owner_user_id,approved_at) VALUES(pg_temp.u(11),'Test',pg_temp.u(3),now());
INSERT INTO public.club_coaches(club_id,coach_profile_id,is_head) VALUES(pg_temp.u(11),pg_temp.u(7),false);
INSERT INTO public.sports(id,code,name) VALUES(pg_temp.u(9),'FIXTURE','Test');
INSERT INTO public.locations(id,name,type,created_by_user_id,club_id) VALUES
(pg_temp.u(10),'Pool','POOL',pg_temp.u(2),null),(pg_temp.u(12),'Pool','POOL',pg_temp.u(3),pg_temp.u(11));
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    base jsonb := '{"name":"Test","description":"Example","sport":"Test","location":"Pool","coach":"Test","capacity":8,"amount":2500}';
    payload jsonb;
    k text;
    actor uuid;
    portal text;
    req uuid;
    result uuid;
    cover_id uuid;
BEGIN
    FOR i IN 1..3 LOOP
        actor := pg_temp.u(i);
        PERFORM set_config('request.jwt.claim.sub',actor::text,true);
        portal := CASE WHEN i=3 THEN 'CLUB' ELSE 'COACH' END;
        FOREACH k IN ARRAY ARRAY['course','activity','camp'] LOOP
            req := pg_temp.request_key();
            payload := base || jsonb_build_object('kind',k) || CASE k
            WHEN 'camp' THEN jsonb_build_object('photo',repeat('a',64),'startDate',current_date+3,'endDate',current_date+6,'rules','Test',
              'ages','[{"age_from":0,"age_to":17,"amount":2500,"components":[{"name":"Participare","amount":2500}]}]'::jsonb,
              'adult','{"amount":2500,"components":[{"name":"Participare","amount":2500}]}'::jsonb)
            WHEN 'course' THEN '{"weekday":2,"startTime":"09:00","endTime":"10:00"}'::jsonb
            ELSE jsonb_build_object('startDate',current_date+4,'startTime','09:00','endTime','10:00') END;
            IF i=1 THEN
                BEGIN
                    PERFORM public.moti_create_offer(actor,portal,req,payload);
                    RAISE EXCEPTION 'parent accepted';
                EXCEPTION WHEN insufficient_privilege THEN NULL; END;
                CONTINUE;
            END IF;
            IF k='camp' THEN
                cover_id := public.moti_create_offer(actor,portal,req,payload,true);
                ASSERT public.moti_create_offer(actor,portal,req,payload,true)=cover_id;
                BEGIN
                    PERFORM public.moti_create_offer(actor,portal,req,payload);
                    RAISE EXCEPTION 'missing cover accepted';
                EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='MOTI_PHOTO'; END;
                INSERT INTO storage.objects(bucket_id,name,owner_id)
                VALUES('moti-covers',cover_id::text||'/moti/cover.jpg',actor::text);
                ASSERT NOT EXISTS (SELECT FROM storage.objects WHERE bucket_id='moti-covers');
                ASSERT private.moti_uploaded(cover_id::text||'/moti/cover.jpg');
            END IF;
            BEGIN
                PERFORM public.moti_create_offer(pg_temp.u(1),portal,req,payload);
                RAISE EXCEPTION 'wrong actor accepted';
            EXCEPTION WHEN insufficient_privilege THEN NULL; END;
            result := public.moti_create_offer(actor,portal,req,payload);
            ASSERT public.moti_create_offer(actor,portal,req,payload)=result;
            BEGIN
                PERFORM public.moti_create_offer(actor,portal,req,payload||'{"capacity":9}');
                RAISE EXCEPTION 'changed payload accepted';
            EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='MOTI_CHANGED'; END;
            IF k='course' THEN
                ASSERT (SELECT NOT active AND price=2500 AND price_per_session=2500 AND coach_id=pg_temp.u(2)
                  AND payment_recipient=portal FROM public.courses WHERE id=result);
                ASSERT (SELECT count(*) BETWEEN 8 AND 9 FROM public.course_occurrences WHERE course_id=result);
            ELSIF k='activity' THEN
                ASSERT (SELECT NOT active AND price=2500 AND payment_recipient=portal AND coach_id=pg_temp.u(2)
                    FROM public.activities WHERE id=result);
            ELSE
                ASSERT (SELECT rules='Test' AND pricing_mode='by_age' AND capacity=8 AND hero_photo_storage_path IS NOT NULL AND id=cover_id FROM public.camps WHERE id=result);
                ASSERT (SELECT amount=2500 FROM public.camp_adult_prices WHERE camp_id=result);
                ASSERT (SELECT amount=2500 FROM public.camp_age_prices WHERE camp_id=result);
            END IF;
            RAISE NOTICE 'passed % %',portal,k;
        END LOOP;
        IF i>1 THEN
            BEGIN
                PERFORM public.moti_create_offer(actor,portal,pg_temp.request_key(),payload||'{"location":"unknown"}',true);
                RAISE EXCEPTION 'unknown location accepted';
            EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='MOTI_LOCATION'; END;
            BEGIN
                PERFORM public.moti_create_offer(actor,portal,pg_temp.request_key(),payload||'{"capacity":-1}',true);
                RAISE EXCEPTION 'negative seats accepted';
            EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='MOTI_FIELDS'; END;
            BEGIN
                PERFORM public.moti_create_offer(actor,portal,pg_temp.request_key(),payload||'{"amount":-1}',true);
                RAISE EXCEPTION 'negative price accepted';
            EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='MOTI_FIELDS'; END;
            ASSERT (SELECT count(*)=4 FROM public.moti_offer_receipts);
        END IF;
    END LOOP;
END $$;
RESET ROLE;
CREATE TEMP TABLE saved AS SELECT request_id FROM public.moti_offer_receipts WHERE actor=pg_temp.u(3) LIMIT 1;
GRANT SELECT ON saved TO authenticated;
INSERT INTO public.moti_offer_receipts(actor,request_id,cover,fingerprint)
VALUES(pg_temp.u(2),pg_temp.request_key(),true,sha256(''::bytea));
INSERT INTO storage.objects(bucket_id,name,owner_id)
SELECT 'moti-covers',offer_id::text||'/moti/cover.jpg',actor::text
FROM public.moti_offer_receipts WHERE cover AND NOT EXISTS
 (SELECT 1 FROM storage.objects WHERE name=offer_id::text||'/moti/cover.jpg');
SET LOCAL ROLE service_role;
DO $$ BEGIN ASSERT NOT EXISTS (SELECT FROM public.expire_moti_uploads()); END $$;
RESET ROLE;
-- Advance age only in this isolated fixture. Recompute the generated column.
DO $age$
BEGIN
 EXECUTE replace(pg_get_functiondef('private.moti_request_time(uuid)'::regprocedure),
    '1000.0) END','1000.0) - interval ''2 days'' END');
END $age$;
UPDATE public.moti_offer_receipts SET request_id=request_id;
UPDATE storage.objects SET created_at=now()-interval '2 days' WHERE bucket_id='moti-covers';
SET LOCAL session_replication_role=replica;
UPDATE public.profiles SET enabled=false WHERE id=md5('2')::uuid;
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE service_role;

DO $$ BEGIN ASSERT (SELECT count(*)=1 FROM public.expire_moti_uploads()); END $$;
RESET ROLE;
DO $$ BEGIN ASSERT NOT EXISTS (SELECT FROM public.moti_offer_receipts); END $$;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 PERFORM set_config('request.jwt.claim.sub',pg_temp.u(3)::text,true);
 PERFORM public.moti_create_offer(pg_temp.u(3),'CLUB',(SELECT request_id FROM saved),'{}');
 RAISE EXCEPTION 'expired key accepted';
EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='MOTI_EXPIRED';
END $$;
ROLLBACK;
