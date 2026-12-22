-- A league's first week is practice, and each team's lowest finished week after it is dropped from the season total.
-- On for every league. The league host can turn it off in League settings.
-- The standings page works the totals out itself (frontend/src/lib/standings.ts). The waiver order here follows the same rules.
-- Run this before the site update. Sites without the update keep working, but still add up every week.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

alter table public.leagues add column practice_and_drop boolean default true;   -- Null means on, so league copies from before this still restore.
-- The season week a league starts in. Every league starts in Week 1 for now, and null is read as 1.
alter table public.leagues add column first_week int default 1 check (first_week >= 1);
grant select (practice_and_drop, first_week) on public.leagues to anon, authenticated;

do $do$
declare v text := pg_get_functiondef('public.update_league_settings(bigint, jsonb)'::regprocedure);
begin
    if position('        count_score = v_new_count,' in v) = 0 then
        raise exception 'update_league_settings has changed. Check it, then update this file.';
    end if;
    execute replace(v, '        count_score = v_new_count,',
        '        count_score = v_new_count,' || chr(10) || '        practice_and_drop = coalesce((p_patch->>''practice_and_drop'')::boolean, practice_and_drop),');
end $do$;

-- League History records when a host turns this on or off.
do $do$
declare v text := pg_get_functiondef('public.log_league_rules()'::regprocedure);
begin
    if position('''count_score'', ''trade_mode''' in v) = 0 then
        raise exception 'log_league_rules has changed. Check it, then update this file.';
    end if;
    execute replace(v, '''count_score'', ''trade_mode''', '''count_score'', ''practice_and_drop'', ''trade_mode''');
end $do$;

-- Lowest season total first. Tied teams (everyone, until a counting week has scores) go by draft order, last pick first.
do $do$ begin
    if position('sum(total) as total from public.team_week_scores' in pg_get_functiondef('public.waiver_base_order(bigint)'::regprocedure)) = 0
       or position('not public.team_is_removed(m.id)' in pg_get_functiondef('public.waiver_base_order(bigint)'::regprocedure)) = 0 then
        raise exception 'waiver_base_order has changed. Check it, then update this file.';
    end if;
end $do$;
create or replace function public.waiver_base_order(p_league bigint) returns bigint[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    with calendar as (
        select l.id, coalesce(l.practice_and_drop, true) as practice_and_drop, coalesce(l.first_week, 1) as first_week,
               least(public.current_lineup_week() - 1, s.last_week) as locked,
               least(public.current_lineup_week() - 2, s.last_week) as finished   -- The newest locked week is still being played.
          from public.leagues l
         cross join (select coalesce(max(week_number), 0) as last_week from public.ncaa_meets where season_year = public.current_season()) s
         where l.id = p_league
    ), scores as materialized (
        select league_member_id, week_number, total from public.team_week_scores
         where league_id = p_league and season_year = public.current_season()
    ), totals as (
        select m.id, m.draft_position,
               coalesce(sum(coalesce(s.total, 0)), 0)
               -- A week with no lineup is a 0. With only one finished week there's nothing to choose between, so it stays.
               - case when c.practice_and_drop and c.finished >= c.first_week + 2 then min(coalesce(s.total, 0)) filter (where w.week <= c.finished) else 0 end as total
          from public.league_members m
          join calendar c on c.id = m.league_id
          left join lateral generate_series(c.first_week + case when c.practice_and_drop then 1 else 0 end, c.locked) as w (week) on true
          left join scores s on s.league_member_id = m.id and s.week_number = w.week
         where m.is_playing and not public.team_is_removed(m.id)
         group by m.id, m.draft_position, c.practice_and_drop, c.finished, c.first_week
    )
    select coalesce(array_agg(id order by total asc, coalesce(draft_position, 100000) desc, id desc), '{}') from totals
$function$;
commit;
