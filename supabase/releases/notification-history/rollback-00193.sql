BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF to_regprocedure('private.import_notifications()') IS NOT NULL THEN
        RAISE EXCEPTION 'Anulează întâi 00194–00198.';
    END IF;
    PERFORM cron.unschedule('notification-expiry');
END;
$guard$;

DROP TRIGGER notification_clear ON public.profiles;
DROP FUNCTION public.list_notifications(int, int), public.notification_unread_count(),
    public.mark_notifications_read(uuid, boolean);
DROP FUNCTION private.notify_account(uuid, text, text, text), private.clear_notification_history(),
    private.notification_role(), private.notification_path(text, text);
DROP TABLE private.notification_inbox;
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'notification_inbox';
NOTIFY pgrst, 'reload schema';
COMMIT;
