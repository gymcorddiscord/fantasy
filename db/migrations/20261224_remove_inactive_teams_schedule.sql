-- Starts the hourly check. Until this runs, no team is ever removed.
select cron.schedule('gymcord-inactive-teams', '10 * * * *', $$select public.process_inactive_teams()$$);
