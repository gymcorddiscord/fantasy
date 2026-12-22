-- Run after the discord-league function is deployed. Takes down posts for leagues that have drafted, even when nobody is
-- on the site. Calls the function only when there's a post to take down. A failed run is tried again next time.
select cron.schedule('gymcord-discord-posts', '*/5 * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"tidy"}', 'application/json')
       where exists (select 1 from public.discord_overdue())$$);
