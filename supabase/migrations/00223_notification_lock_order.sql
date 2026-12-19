CREATE OR REPLACE FUNCTION private.allow_history_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.profiles
 WHERE id=NEW.recipient AND role=NEW.audience AND enabled AND deleted_at IS NULL FOR SHARE SKIP LOCKED;
 IF NOT FOUND OR EXISTS (SELECT FROM private.notification_objections WHERE recipient=NEW.recipient)
 THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
