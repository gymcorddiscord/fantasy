-- Undoes 20270126_fill_missed_lineups.sql. Put the older site back first. Lineups the site already filled in stay, so no score changes.
select cron.unschedule(jobname) from cron.job where jobname = 'gymcord-missed-lineups';
begin;
set local lock_timeout = '3s';
drop function public.process_missed_lineups();
drop function public.fill_missed_lineups(bigint, int, int);
create or replace function public.removes_inactive_teams(p_league bigint) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(l.remove_inactive, true) and l.trade_mode <> 'none'
       and (select count(*) from public.league_members m
             where m.league_id = l.id and m.is_playing and not public.team_is_removed(m.id)) >= 2
      from public.leagues l where l.id = p_league
$function$;
alter table public.lineup_selections drop column filled;
grant insert, update on public.lineup_selections to authenticated;
commit;
