-- Run after the bot is updated. Looks every 2 minutes instead of 5, so people without a team name are announced on time.
-- It still calls the bot only when there's something to do. The same name replaces the old job.
select cron.schedule('gymcord-discord-posts', '*/2 * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"tidy"}', 'application/json')
       where exists (select 1 from public.discord_overdue())$$);
