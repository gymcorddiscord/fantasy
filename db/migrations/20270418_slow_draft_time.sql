-- Slow drafts: a league can have its own time for each pick (10 minutes to 12 hours). Empty: worked out from the time left, as before.
-- slow_draft_tune() is what sets the time again at every round, after a pause and when the site opens again.
-- What the draft does at finish_by doesn't change here. Undo: 20270418_slow_draft_time_UNDO.sql.
begin;
set local lock_timeout = '3s';
alter table public.leagues add column if not exists slow_seconds int;
alter table public.leagues drop constraint if exists leagues_slow_seconds_check;
alter table public.leagues add constraint leagues_slow_seconds_check check (slow_seconds between 600 and 43200 and slow_seconds % 60 = 0);
grant select (slow_seconds) on public.leagues to anon, authenticated;

create or replace function public.slow_draft_tune(p_league bigint)
returns int language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts d
       set seconds = coalesce((select l.slow_seconds from public.leagues l where l.id = d.league_id),
                              greatest(60, public.slow_draft_seconds(clock_timestamp(), d.finish_by, cardinality(d.team_ids) * d.rounds - d.n)))
     where d.league_id = p_league returning d.seconds
$$;
commit;
