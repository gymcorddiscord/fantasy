-- Runs each injury draft at the time its league host picked, within 5 minutes.
select cron.schedule('gymcord-injury-drafts', '*/5 * * * *', 'select public.process_injury_drafts() where not public.site_is_closed()');
