-- Starts filling in missed lineups. Run it once the site that says so is live. Until then nothing is filled in.
select cron.schedule('gymcord-missed-lineups', '2 * * * *', 'select public.process_missed_lineups() where not public.site_is_closed()');
