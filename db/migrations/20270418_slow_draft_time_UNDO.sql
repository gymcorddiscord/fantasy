-- Undoes 20270418_slow_draft_time.sql. Leagues with their own time go back to the worked out one at their next round.
begin;
set local lock_timeout = '3s';
create or replace function public.slow_draft_tune(p_league bigint)
returns int language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts
       set seconds = greatest(60, public.slow_draft_seconds(clock_timestamp(), finish_by, cardinality(team_ids) * rounds - n))
     where league_id = p_league returning seconds
$$;
alter table public.leagues drop column if exists slow_seconds;
commit;
