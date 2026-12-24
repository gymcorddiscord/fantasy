-- Run after the discord-league function is deployed. Until this runs, no reminder is posted.
-- Thursday evening Eastern is Thursday 22:00 to Friday 05:00 in the database's time (UTC), in winter and summer time.
select cron.schedule('gymcord-lineup-reminder', '*/5 0-4,22,23 * * 4,5',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"remind_lineups"}', 'application/json')
       where public.lineup_reminder_due()$$);
