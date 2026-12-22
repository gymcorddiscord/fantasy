-- Undo of 20261225_practice_week_and_dropped_week.sql. Take the site back to the version before v0.3.58 first: it reads leagues.practice_and_drop and first_week.
-- If the late-start release (v0.3.59) is out, it uses first_week too: don't run this without checking.
begin;
set local lock_timeout = '3s';
create or replace function public.waiver_base_order(p_league bigint) returns bigint[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(array_agg(m.id order by coalesce(t.total, 0) asc,
                                          coalesce(m.draft_position, 100000) desc, m.id desc), '{}')
      from public.league_members m
      left join (select league_member_id, sum(total) as total from public.team_week_scores
                  where league_id = p_league and season_year = public.current_season()
                  group by league_member_id) t on t.league_member_id = m.id
     where m.league_id = p_league and m.is_playing and not public.team_is_removed(m.id)
$function$;
do $do$ begin
    execute replace(pg_get_functiondef('public.update_league_settings(bigint, jsonb)'::regprocedure),
        chr(10) || '        practice_and_drop = coalesce((p_patch->>''practice_and_drop'')::boolean, practice_and_drop),', '');
    execute replace(pg_get_functiondef('public.log_league_rules()'::regprocedure), ' ''practice_and_drop'',', '');
end $do$;
alter table public.leagues drop column practice_and_drop, drop column first_week;
commit;
