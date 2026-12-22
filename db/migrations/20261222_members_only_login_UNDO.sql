-- Takes out the members-only login completely. The site lets everyone in when these are missing.
select cron.unschedule(jobid) from cron.job where jobname = 'gymcord-membership';
do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'roster_gymnasts', 'lineup_selections', 'draft_list_entries', 'waiver_claims', 'trade_requests'] loop
        execute format('drop trigger if exists members_only_guard on public.%I', t);
    end loop;
end $$;
drop function if exists public.members_only_guard(), public.my_access(), public.is_outsider(uuid), public.membership_mode(),
    public.membership_claim(uuid, int), public.membership_save(uuid, boolean);
drop table if exists public.discord_membership, public.membership_settings;
