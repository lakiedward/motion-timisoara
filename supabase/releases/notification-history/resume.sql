SELECT cron.alter_job(jobid, active := true) FROM cron.job WHERE jobname = 'dispatch-parent-push';
SELECT jobname, active FROM cron.job WHERE jobname IN ('dispatch-parent-push', 'notification-import', 'notification-expiry');
