-- Turns automatic removal off and takes it out. Run after the site is back on the version before it.
-- Teams still marked removed keep their place, but their gymnasts stay in the draft pool: bring them back first if they should have them.
begin;
select cron.unschedule('gymcord-inactive-teams') where exists (select 1 from cron.job where jobname = 'gymcord-inactive-teams');
drop trigger leagues_stamp_inactive_rule on public.leagues;
drop trigger ab_removed_team on public.league_members;
drop trigger ab_removed_team on public.roster_gymnasts;
drop trigger ab_removed_team on public.waiver_claims;
drop trigger ab_removed_team on public.trade_requests;
create or replace function public.waiver_base_order(p_league bigint) returns bigint[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(array_agg(m.id order by coalesce(t.total, 0) asc,
                                          coalesce(m.draft_position, 100000) desc, m.id desc), '{}')
      from public.league_members m
      left join (select league_member_id, sum(total) as total from public.team_week_scores
                  where league_id = p_league and season_year = public.current_season()
                  group by league_member_id) t on t.league_member_id = m.id
     where m.league_id = p_league and m.is_playing
$function$;
do $do$ begin
    execute replace(pg_get_functiondef('league_backups.tables()'::regprocedure), E',\n           (16, ''removed_teams'', ''league_id = $1''),\n           (17, ''team_warnings'', ''league_member_id in (select id from public.league_members where league_id = $1)'')', '');
    execute replace(pg_get_functiondef('public.log_league_rules()'::regprocedure), '''remove_inactive'', ', '');
    execute replace(pg_get_functiondef('league_backups.restore(bigint, timestamptz)'::regprocedure), '''removed_teams'', ''team_warnings'', ', '');
end $do$;
drop function public.inactive_teams(bigint), public.restore_removed_team(bigint), public.set_remove_inactive(bigint, boolean),
    public.process_inactive_teams(), public.teams_to_warn(bigint), public.removal_due_at(bigint), public.remove_inactive_team(bigint), public.removes_inactive_teams(bigint),
    public.missed_lineup_weeks(bigint), public.team_is_removed(bigint), public.guard_removed_team(), public.stamp_inactive_rule();
drop table public.team_warnings, public.removed_teams, public.excused_lineup_weeks, public.inactive_team_rule;
alter table public.leagues drop column remove_inactive, drop column inactive_rule_since;
commit;
