SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $guard$
DECLARE
    expected RECORD;
    v_active BOOLEAN;
BEGIN
    IF to_regclass('private.notification_inbox') IS NULL THEN
        RAISE EXCEPTION 'Aplică întâi 00193.';
    END IF;
    IF to_regprocedure('private.import_notifications()') IS NOT NULL
        OR to_regclass('private.notification_objections') IS NOT NULL
        OR to_regprocedure('public.web_push_enabled()') IS NOT NULL THEN
        RAISE EXCEPTION 'O parte din 00194–00198 există deja. Oprește publicarea.';
    END IF;
    FOR expected IN SELECT * FROM (VALUES
        ('private.require_push_parent()', '5a3bc33ed388c0cc4afe060cfb934e91'),
        ('private.push_device_current(public.push_devices)', '0c532bf4748cd27062a8fd022e795729'),
        ('public.claim_push_deliveries(integer)', '7edd42cfcf9a4cac1a9fb09f2cd827f1'),
        ('public.register_push_device(uuid,uuid,text,text)', '61f561bde5e50a396c29f041a232d541'),
        ('public.prepare_push_delivery(uuid,uuid)', '261af9f2f4277da32f922ae3d6182be8')
    ) functions(signature, hash) LOOP
        IF md5(replace(pg_get_functiondef(expected.signature::regprocedure), chr(13), '')) <> expected.hash THEN
            RAISE EXCEPTION 'Funcția % diferă de cea verificată. Oprește publicarea.', expected.signature;
        END IF;
    END LOOP;
    SELECT active INTO STRICT v_active FROM cron.job WHERE jobname = 'dispatch-parent-push';
    IF v_active THEN
        RAISE EXCEPTION 'Oprește întâi jobul dispatch-parent-push (pause.sql).';
    END IF;
    IF EXISTS (SELECT 1 FROM private.push_deliveries WHERE lease_until > now()) THEN
        RAISE EXCEPTION 'O notificare este încă în curs de trimitere. Așteaptă expirarea și reia.';
    END IF;
END;
$guard$;
