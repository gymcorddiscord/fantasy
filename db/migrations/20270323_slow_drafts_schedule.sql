-- Run after the discord-league function that knows 'turns' is deployed. Every minute, but it only calls the bot when there's something to say.
select cron.schedule('gymcord-slow-draft-turns', '* * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"turns"}', 'application/json')
       where not public.site_is_closed() and exists (select 1 from public.slow_draft_turns_due())$$);
