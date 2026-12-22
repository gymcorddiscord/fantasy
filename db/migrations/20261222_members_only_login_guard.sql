-- Run before turning test_mode or live_mode to 'on'. Does nothing while both are off or watch.
set local lock_timeout = '3s';
do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'roster_gymnasts', 'lineup_selections', 'draft_list_entries', 'waiver_claims', 'trade_requests'] loop
        execute format('drop trigger if exists members_only_guard on public.%I', t);
        execute format('create trigger members_only_guard before insert or update or delete on public.%I for each statement execute function public.members_only_guard()', t);
    end loop;
end $$;
