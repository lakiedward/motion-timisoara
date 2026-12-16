-- 00189 — One reminder email per parent, 7 days before their pending health data is deleted (variant A of 00188).
--
-- Number 00189: 00186 is the highest number on master, 00187 is taken by PR #556 and 00188 by PR #557.
-- Apply after 00188 (reads public.child_health_pending).
--
-- Text: Livia Legal Motion, 2026-12-16 "email de reamintire", approved by the owner on 2026-12-16.
-- The Edge Function send-health-consent-reminders sends it through the existing transactional channel
-- (Resend, the sender of the subscription emails). It runs only when HEALTH_REMINDER_EMAILS_MODE is test or live.
--
-- public.child_health_reminder_log keeps one row per parent (primary key), so a parent is never emailed twice;
-- a failed send is retried at most 3 times. It holds no email address and no health data. Service role only.

CREATE TABLE public.child_health_reminder_log (
    parent_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
    provider_message_id TEXT CHECK (char_length(provider_message_id) <= 200),
    error TEXT CHECK (char_length(error) <= 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ
);

CREATE FUNCTION private.touch_child_health_reminder_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;
CREATE TRIGGER child_health_reminder_log_touch
    BEFORE UPDATE ON public.child_health_reminder_log
    FOR EACH ROW
    EXECUTE FUNCTION private.touch_child_health_reminder_log();

ALTER TABLE public.child_health_reminder_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.child_health_reminder_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.child_health_reminder_log TO service_role;

CREATE FUNCTION public.call_send_health_consent_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_key TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.child_health_pending WHERE delete_after <= now() + INTERVAL '7 days') THEN
        RETURN;
    END IF;
    SELECT decrypted_secret INTO v_key
    FROM vault.decrypted_secrets
    WHERE name = 'service_role_key'
    LIMIT 1;
    IF v_key IS NULL THEN
        RAISE WARNING 'Health consent reminders do not run: service_role_key is missing from Vault.';
        RETURN;
    END IF;
    PERFORM net.http_post(
        url := 'https://ehdzafadshbaaghzdzdo.supabase.co/functions/v1/send-health-consent-reminders',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || v_key
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
    );
END;
$$;
REVOKE ALL ON FUNCTION public.call_send_health_consent_reminders() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('child-health-reminders')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'child-health-reminders');

-- 08:05 UTC is 10:05 (winter) or 11:05 (summer) in Bucharest.
SELECT cron.schedule(
    'child-health-reminders',
    '5 8 * * *',
    $cron$SELECT public.call_send_health_consent_reminders();$cron$
);
