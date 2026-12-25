-- Local proposal: a request is valid for 24 hours, with 5 minutes clock skew.
-- The immutable UUIDv7 timestamp still rejects replay after all receipts are removed.
CREATE FUNCTION private.moti_request_time(k uuid) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
    SELECT CASE WHEN substr(k::text,15,1)='7' THEN
      to_timestamp(('x'||left(replace(k::text,'-',''),12))::bit(48)::bigint / 1000.0) END
$$;
REVOKE ALL ON FUNCTION private.moti_request_time(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.moti_request_time(uuid) TO authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('moti-covers','moti-covers',false,10485760,ARRAY['image/jpeg','image/webp','image/png']);

-- One confirmation, one transaction. Never store messages or offer text in receipts.
CREATE TABLE public.moti_offer_receipts (
    actor uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    cover boolean NOT NULL DEFAULT false,
    fingerprint bytea NOT NULL CHECK(octet_length(fingerprint)=32),
    issued_at timestamptz GENERATED ALWAYS AS
        (private.moti_request_time(request_id)) STORED NOT NULL,
    offer_id uuid NOT NULL DEFAULT gen_random_uuid(),
    PRIMARY KEY (actor, request_id, cover)
);
ALTER TABLE public.moti_offer_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.moti_offer_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT(actor, request_id, fingerprint, cover) ON public.moti_offer_receipts TO authenticated;
CREATE POLICY moti_receipts_read ON public.moti_offer_receipts FOR SELECT TO authenticated
    USING (actor = (SELECT auth.uid()));
CREATE POLICY moti_receipts_insert ON public.moti_offer_receipts FOR INSERT TO authenticated
    WITH CHECK (private.moti_request_time(request_id) BETWEEN clock_timestamp()-interval '24 hours' AND clock_timestamp()+interval '5 minutes'
        AND actor = (SELECT auth.uid()) AND (SELECT public.get_my_role()) IN ('COACH','CLUB'));

-- Reserve one server-generated path before a camp exists. No overwrite or delete grant.
CREATE POLICY moti_cover_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
    bucket_id='moti-covers' AND (SELECT public.get_my_role()) IN ('COACH','CLUB')
    AND EXISTS (SELECT FROM public.moti_offer_receipts r WHERE r.actor=(SELECT auth.uid())
        AND r.issued_at>now()-interval '24 hours' AND r.cover AND name=r.offer_id::text||'/moti/cover.jpg')
);
-- Only the public reader (anon, never the uploader) sees the exact committed hero.
CREATE POLICY moti_cover_published ON storage.objects FOR SELECT TO anon USING (
    bucket_id='moti-covers' AND EXISTS (
        SELECT FROM public.camps c WHERE c.id=public.safe_uuid(split_part(storage.objects.name,'/',1))
        AND c.hero_photo_storage_path=storage.objects.name
    )
);

-- No client SELECT, signing, update or delete of the staged file.
CREATE FUNCTION private.moti_uploaded(path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
    SELECT EXISTS (SELECT FROM storage.objects WHERE bucket_id='moti-covers'
        AND name=path AND owner_id=auth.uid()::text)
$$;
REVOKE ALL ON FUNCTION private.moti_uploaded(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.moti_uploaded(text) TO authenticated;

CREATE INDEX moti_receipts_issued ON public.moti_offer_receipts(issued_at);
-- Called from the existing scheduled media worker. Files are removed via Storage HTTP.
-- Keep successful covers independently of account status and receipt lifetime.
CREATE FUNCTION public.expire_moti_uploads() RETURNS TABLE(path text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
    DELETE FROM public.moti_offer_receipts WHERE issued_at <= now()-interval '24 hours';
    RETURN QUERY SELECT o.name FROM storage.objects o
      WHERE o.bucket_id='moti-covers'
        AND o.created_at < now()-interval '25 hours'
        AND NOT EXISTS (SELECT FROM public.camps c WHERE c.hero_photo_storage_path=o.name)
        AND NOT EXISTS (SELECT FROM public.moti_offer_receipts r WHERE r.cover
            AND o.name=r.offer_id::text||'/moti/cover.jpg')
      ORDER BY o.created_at,o.name LIMIT 100;
END $$;
REVOKE ALL ON FUNCTION public.expire_moti_uploads() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_moti_uploads() TO service_role;

CREATE FUNCTION public.moti_create_offer(p_actor uuid, p_role text, p_request uuid, p_offer jsonb, p_prepare boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    caller uuid := auth.uid();
    actual text := public.get_my_role();
    kind text := p_offer->>'kind';
    label text := trim(p_offer->>'name');
    details text := nullif(trim(p_offer->>'description'), '');
    seats integer := (p_offer->>'capacity')::int;
    amount bigint := (p_offer->>'amount')::bigint;
    fingerprint_input bytea := sha256(convert_to(p_role || p_offer::text,'UTF8'));
    receipt public.moti_offer_receipts;
    cover_id uuid;
    cover_path text;
    club uuid;
    coach uuid;
    loc uuid;
    sport uuid;
    first_day date := (p_offer->>'startDate')::date;
    last_day date := (p_offer->>'endDate')::date;
    today date := (now() AT TIME ZONE 'Europe/Bucharest')::date;
    opening time := (p_offer->>'startTime')::time;
    closing time := (p_offer->>'endTime')::time;
    weekday integer := (p_offer->>'weekday')::int;
    program text;
BEGIN
    IF caller IS NULL OR caller IS DISTINCT FROM p_actor OR p_request IS NULL
       OR actual IS NULL OR actual NOT IN ('CLUB','COACH') OR p_role IS NULL
       OR p_role NOT IN ('CLUB','COACH') OR (p_role='COACH' AND actual <> 'COACH') THEN
        RAISE EXCEPTION 'MOTI_ROLE' USING ERRCODE='42501';
    END IF;
    IF private.moti_request_time(p_request) IS NULL OR
       private.moti_request_time(p_request) <= clock_timestamp()-interval '24 hours' OR
       private.moti_request_time(p_request) > clock_timestamp()+interval '5 minutes' THEN
        RAISE EXCEPTION 'MOTI_EXPIRED' USING ERRCODE='22023';
    END IF;
    IF p_role='CLUB' THEN
        SELECT id INTO STRICT club FROM public.clubs
          WHERE owner_user_id=caller AND approved_at IS NOT NULL AND id IN (SELECT public.my_club_ids());
    ELSE
        SELECT user_id INTO STRICT coach FROM public.coach_profiles WHERE user_id=caller;
    END IF;
    IF kind IS NULL OR kind NOT IN ('course','activity','camp') OR label IS NULL
       OR length(label) NOT BETWEEN 3 AND 120 OR length(details)>2000
       OR seats IS NULL OR seats<1 OR amount IS NULL OR amount NOT BETWEEN 0 AND 9007199254740991
       OR (kind <> 'camp' AND (details IS NULL OR p_offer ? 'rules'))
       OR (kind <> 'course' AND (first_day IS NULL OR first_day < today))
       OR (kind <> 'camp' AND (opening IS NULL OR closing IS NULL OR closing<=opening)) THEN
        RAISE EXCEPTION 'MOTI_FIELDS' USING ERRCODE='22023';
    END IF;
    IF p_prepare IS NULL OR (p_prepare AND kind<>'camp') OR
        (kind='camp' AND coalesce(p_offer->>'photo','') !~ '^[a-f0-9]{64}$') THEN
        RAISE EXCEPTION 'MOTI_PHOTO' USING ERRCODE='22023';
    END IF;
    IF kind='camp' AND NOT p_prepare THEN
        SELECT offer_id INTO cover_id FROM public.moti_offer_receipts
          WHERE actor=caller AND request_id=p_request AND cover AND fingerprint=fingerprint_input;
        IF NOT FOUND THEN RAISE EXCEPTION 'MOTI_CHANGED' USING ERRCODE='22023'; END IF;
    END IF;
    INSERT INTO public.moti_offer_receipts(actor,request_id,fingerprint,cover)
        VALUES(caller,p_request,fingerprint_input,p_prepare)
        ON CONFLICT DO NOTHING RETURNING * INTO receipt;
    IF NOT FOUND THEN
        SELECT * INTO STRICT receipt FROM public.moti_offer_receipts WHERE actor=caller AND request_id=p_request AND cover=p_prepare;
        IF receipt.fingerprint IS DISTINCT FROM fingerprint_input THEN
            RAISE EXCEPTION 'MOTI_CHANGED' USING ERRCODE='22023';
        END IF;
        RETURN coalesce(cover_id,receipt.offer_id);
    END IF;
    BEGIN
        SELECT id INTO STRICT loc FROM public.locations WHERE is_active
          AND lower(trim(name))=lower(trim(p_offer->>'location'))
          AND ((club IS NOT NULL AND club_id=club) OR
               (club IS NULL AND created_by_user_id=caller AND club_id IS NULL));
    EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MOTI_LOCATION';
    END;
    IF kind='camp' THEN
        IF last_day IS NULL OR last_day<first_day OR length(p_offer->>'rules')>8000
          OR jsonb_typeof(p_offer->'ages') IS DISTINCT FROM 'array'
          OR jsonb_array_length(p_offer->'ages')<>1 OR (p_offer#>>'{ages,0,amount}')::bigint IS DISTINCT FROM amount
          OR jsonb_typeof(p_offer->'adult') IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'MOTI_FIELDS' USING ERRCODE='22023';
        END IF;
        IF p_prepare THEN RETURN receipt.offer_id; END IF;
        cover_path := cover_id::text||'/moti/cover.jpg';
        IF NOT private.moti_uploaded(cover_path) THEN RAISE EXCEPTION 'MOTI_PHOTO'; END IF;
        PERFORM public.save_camp_offer(cover_id,jsonb_build_object(
            'title',label,'slug','tabara-'||cover_id,'description',details,
            'period_start',first_day,'period_end',last_day,'rules',p_offer->>'rules',
            'capacity',seats,'location_id',loc,'allow_cash',false,'deposit_mode','OFF','deposit_value',0),
            club,coach,0,'RON',null,'[]','by_age',p_offer->'ages',p_offer->'adult');
        UPDATE public.camps SET hero_photo_storage_path=cover_path WHERE id=cover_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'MOTI_PHOTO'; END IF;
        RETURN cover_id;
    END IF;
    BEGIN
        SELECT id INTO STRICT sport FROM public.sports WHERE lower(trim(name))=lower(trim(p_offer->>'sport'));
    EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MOTI_SPORT';
    END;
    IF club IS NOT NULL THEN
        BEGIN
            SELECT cp.user_id INTO STRICT coach FROM public.club_coach_contacts(club) c
            JOIN public.coach_profiles cp ON cp.id=c.coach_profile_id
            WHERE lower(trim(c.name))=lower(trim(p_offer->>'coach'));
        EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MOTI_COACH';
        END;
    END IF;
    IF kind='activity' THEN
        IF (first_day+opening) AT TIME ZONE 'Europe/Bucharest' <= now() THEN RAISE EXCEPTION 'MOTI_DATE'; END IF;
        INSERT INTO public.activities(id,club_id,coach_id,payment_recipient,name,description,
            sport_id,location_id,activity_date,start_time,end_time,capacity,price,currency,active)
        VALUES(receipt.offer_id,club,coach,p_role,label,details,sport,loc,first_day,opening,closing,seats,amount,'RON',false);
    ELSE
        IF weekday IS NULL OR weekday NOT BETWEEN 1 AND 7 THEN RAISE EXCEPTION 'MOTI_DATE'; END IF;
        program := jsonb_build_object('daySchedules',jsonb_build_object(weekday::text,
            jsonb_build_object('start',p_offer->>'startTime','end',p_offer->>'endTime')))::text;
        INSERT INTO public.courses(id,club_id,coach_id,payment_recipient,name,description,
            sport_id,location_id,recurrence_rule,capacity,price,price_per_session,currency,active)
        VALUES(receipt.offer_id,club,coach,p_role,label,details,sport,loc,program,seats,amount,amount,'RON',false);
        -- Same inclusive eight-week horizon as generateOccurrenceSlots, atomic with the course.
        INSERT INTO public.course_occurrences(course_id,starts_at,ends_at)
        SELECT receipt.offer_id,(today+i+opening) AT TIME ZONE 'Europe/Bucharest',
               (today+i+closing) AT TIME ZONE 'Europe/Bucharest'
        FROM generate_series(0,56) i WHERE extract(isodow FROM today+i)=weekday
          AND (today+i+opening) AT TIME ZONE 'Europe/Bucharest' > now();
    END IF;
    RETURN receipt.offer_id;
END $$;
REVOKE ALL ON FUNCTION public.moti_create_offer(uuid,text,uuid,jsonb,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.moti_create_offer(uuid,text,uuid,jsonb,boolean) TO authenticated;
