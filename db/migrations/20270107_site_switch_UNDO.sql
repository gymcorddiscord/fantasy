-- lineup_reminder_due() (20270327) and the timed jobs ask site_is_closed(). Change them before dropping it, or they stop.
-- Takes the "under construction" switch out. Open the site first, or players' drafts stay paused until someone taps Resume.
set local lock_timeout = '3s';
select cron.schedule('gymcord-waivers', '*/5 * * * *', 'select public.process_due_waivers()');
select cron.schedule('gymcord-autodraft', '*/5 * * * *', 'select public.process_due_autodrafts()');
select cron.schedule('gymcord-live-drafts', '* * * * *', 'select public.process_live_drafts()');
select cron.schedule('gymcord-inactive-teams', '10 * * * *', 'select public.process_inactive_teams()');
do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'roster_gymnasts', 'lineup_selections', 'draft_list_entries', 'waiver_claims', 'trade_requests', 'live_drafts'] loop
        execute format('drop trigger if exists site_closed_guard on public.%I', t);
    end loop;
end $$;
drop function if exists public.set_site_closed(boolean, text), public.site_closed_guard(), public.site_status(), public.site_is_closed();
drop table if exists public.site_switch;
notify pgrst, 'reload schema';
