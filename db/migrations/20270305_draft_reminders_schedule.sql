-- Run after the discord-league function is deployed. Until this runs, no draft reminder is posted.
-- Once a minute, because a reminder 10 minutes ahead can't be 5 minutes late. It only calls the bot when there's something to do.
select cron.schedule('gymcord-draft-reminders', '* * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"remind_drafts"}', 'application/json')
       where exists (select 1 from public.draft_reminders_due())$$);
