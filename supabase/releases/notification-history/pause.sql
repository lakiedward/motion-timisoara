SELECT cron.alter_job(jobid, active := false) FROM cron.job WHERE jobname = 'dispatch-parent-push';
SELECT jobname, active FROM cron.job WHERE jobname = 'dispatch-parent-push';
SELECT count(*) AS in_flight FROM private.push_deliveries WHERE lease_until > now();
