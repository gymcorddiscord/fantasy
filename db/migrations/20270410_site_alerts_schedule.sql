-- Run after 20270410_site_alerts.sql.
select cron.schedule('gymcord-site-health', '*/5 * * * *', 'select public.check_site_health()');
-- The list of job runs is never cleared by itself and grows by about 8,000 lines a day. A week is plenty.
select cron.schedule('gymcord-job-history', '40 9 * * *', $$delete from cron.job_run_details where start_time < now() - interval '7 days'$$);
