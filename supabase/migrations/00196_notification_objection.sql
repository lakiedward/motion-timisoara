-- Owner-only operation after an accepted objection. No client RPC or free text.
CREATE TABLE private.notification_objections (
 recipient uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE
);
ALTER TABLE private.notification_objections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.notification_objections FROM PUBLIC,anon,authenticated,service_role;

-- Both direct events and the importer pass through this gate. Serialize with
-- acceptance on the account row, then check the marker in a fresh snapshot.
CREATE FUNCTION private.allow_history_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.profiles
 WHERE id=NEW.recipient AND role=NEW.audience AND enabled AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND OR EXISTS (SELECT FROM private.notification_objections WHERE recipient=NEW.recipient)
 THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER respect_objection BEFORE INSERT ON private.notification_inbox
FOR EACH ROW EXECUTE FUNCTION private.allow_history_insert();

CREATE FUNCTION private.apply_history_objection(account_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.profiles WHERE id=account_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid account' USING ERRCODE='22023'; END IF;
 INSERT INTO private.notification_objections VALUES(account_id) ON CONFLICT DO NOTHING;
 -- 00195 removes only the related inbox envelopes, cascading to leased deliveries.
 DELETE FROM private.notification_inbox WHERE recipient=account_id;
 -- Web has no independent delivery source. 00195 scrubs the address on revocation.
 UPDATE public.push_devices SET revoked_at=now()
 WHERE user_id=account_id AND platform='web' AND revoked_at IS NULL;
END $$;

CREATE FUNCTION private.guard_web_history_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.profiles WHERE id=NEW.user_id FOR SHARE;
 IF EXISTS (SELECT FROM private.notification_objections WHERE recipient=NEW.user_id)
 THEN RAISE EXCEPTION 'History disabled' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER respect_web_objection BEFORE INSERT ON public.push_devices
FOR EACH ROW WHEN (NEW.platform='web') EXECUTE FUNCTION private.guard_web_history_binding();
REVOKE ALL ON FUNCTION private.guard_web_history_binding() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.forget_history_objection() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM private.notification_objections WHERE recipient=NEW.id;
 RETURN NEW;
END $$;
CREATE TRIGGER forget_objection AFTER UPDATE OF deleted_at ON public.profiles
FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION private.forget_history_objection();
REVOKE ALL ON FUNCTION private.allow_history_insert(),private.apply_history_objection(uuid),
 private.forget_history_objection() FROM PUBLIC,anon,authenticated,service_role;
