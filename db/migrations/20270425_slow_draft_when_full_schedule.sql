-- Run after the discord-league function that knows slow_drafts_hurry_claim is deployed. The same job as before, and now it also runs when a host should hear that time is running out.
select cron.schedule('gymcord-slow-draft-turns', '* * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/discord-league', '{"action":"turns"}', 'application/json')
       where not public.site_is_closed() and (exists (select 1 from public.slow_draft_turns_due()) or exists (select 1 from public.slow_drafts_hurry_due()))$$);
