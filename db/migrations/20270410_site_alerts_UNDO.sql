-- Pause the alert script first, or it reports that the check stopped.
select cron.unschedule(jobid) from cron.job where jobname in ('gymcord-site-health', 'gymcord-job-history');
drop function if exists public.report_page_crash(text, text, text, text), public.site_health(), public.check_site_health(), public.site_problems_now();
drop table if exists public.page_crashes, public.site_problems, public.site_health_answer;
notify pgrst, 'reload schema';
