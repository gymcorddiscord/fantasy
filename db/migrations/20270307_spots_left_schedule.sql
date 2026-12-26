-- Run after the discord-league function that knows 'spots_left' is deployed. Once a minute, and it only calls the bot when there's something to do.
select cron.schedule('gymcord-spots-left', '* * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"spots_left"}', 'application/json')
       where exists (select 1 from public.spots_left_due())$$);
