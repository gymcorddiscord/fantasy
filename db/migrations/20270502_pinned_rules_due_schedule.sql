-- Run after the bot is updated. Every 5 minutes, but it calls the bot only when a channel's pinned rules need writing again.
select cron.schedule('gymcord-pinned-rules', '*/5 * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"tidy"}', 'application/json')
       where exists (select 1 from public.pinned_rules_due())$$);
