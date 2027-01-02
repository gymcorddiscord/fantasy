-- Run after the discord-league function that knows 'rounds' is deployed. Every minute, but it only calls the bot when a live draft has something new.
select cron.schedule('gymcord-draft-rounds', '* * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"rounds"}', 'application/json')
       where not public.site_is_closed() and exists (select 1 from public.live_draft_rounds_due())$$);
