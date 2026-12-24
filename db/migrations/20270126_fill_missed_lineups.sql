-- Versus and Duel leagues: when a week locks, the site fills in every event a team left empty, so nobody's partner or side loses
-- because of one missed lineup. Those leagues don't remove teams for missed lineups either, since that would leave someone without a partner.
-- Other leagues stay the same: a missed week scores 0, and a team is removed after 3 in a row.
-- Run this before the site update. Sites without the update keep working. Nothing is filled in until the schedule file has run.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

-- True for picks the site made. Null means false, so league copies from before this still restore.
alter table public.lineup_selections add column filled boolean default false;
-- Players save picks as before, but can't mark them as the site's. Nobody edits a saved pick: they are added and removed.
revoke insert, update on public.lineup_selections from anon, authenticated;
grant insert (league_id, league_member_id, gymnast_id, event, season_year, week_number) on public.lineup_selections to authenticated;

-- One league's empty events for one week that has locked. Picks like Select top on Lineups: healthy gymnasts who have a meet and compete the event,
-- best average first (this season's, or last season's before her first score), then freshmen without scores while there's room.
-- When there's a spot for the whole roster, everyone goes up, like Put everyone up. Returns how many picks it made.
create function public.fill_missed_lineups(p_league bigint, p_season int, p_week int) returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    n int;
    v_lock timestamptz := public.lineup_lock_at(p_season, p_week);
begin
    if v_lock is null or v_lock > now() then
        raise exception 'Week % hasn''t locked yet', p_week using errcode = 'check_violation';
    end if;
    with league as (
        -- The number up this week was played with, even if the host has changed it since.
        select l.id, u.up_count, u.up_count >= l.roster_size as everyone
          from public.leagues l cross join lateral public.league_rules_for_week(l.id, p_season, p_week) u
         where l.id = p_league and l.format <> 'solo' and coalesce(l.first_week, 1) <= p_week
    ),
    roster as materialized (
        select l.id as league_id, l.up_count, l.everyone, r.league_member_id as member_id, r.gymnast_id, r.sort_order, r.id as spot,
               g.injury_status = 'healthy' as healthy, g.competes_vault, g.competes_bars, g.competes_beam, g.competes_floor,
               exists (select 1 from public.ncaa_meet_teams mt join public.ncaa_meets n on n.id = mt.meet_id
                        where mt.ncaa_team_id = g.ncaa_team_id and n.season_year = p_season and n.week_number = p_week) as has_meet,
               -- A school with no meets loaded at all isn't on a bye, we just don't know.
               not exists (select 1 from public.ncaa_meet_teams mt join public.ncaa_meets n on n.id = mt.meet_id
                            where mt.ncaa_team_id = g.ncaa_team_id and n.season_year = p_season) as no_schedule
          from league l
          join public.roster_gymnasts r on r.league_id = l.id and r.created_at < v_lock
          join public.gymnasts g on g.id = r.gymnast_id
    ),
    averages as materialized (
        select s.gymnast_id, s.event,
               avg(s.score) filter (where s.season_year = p_season) as this_season,
               avg(s.score) filter (where s.season_year = p_season - 1) as last_season
          from public.scores s
         where s.gymnast_id in (select gymnast_id from roster)
           and (s.season_year = p_season - 1 or (s.season_year = p_season and s.week_number < p_week))
         group by s.gymnast_id, s.event
    ),
    choices as (
        select r.*, e.event, a.this_season, coalesce(a.this_season, a.last_season) as value,
               coalesce(case e.event when 'vault' then r.competes_vault when 'bars' then r.competes_bars
                                     when 'beam' then r.competes_beam else r.competes_floor end, false) or a.this_season is not null as competes
          from roster r
         cross join (values ('vault'), ('bars'), ('beam'), ('floor')) e (event)
          left join averages a on a.gymnast_id = r.gymnast_id and a.event = e.event
    ),
    known as (
        select *, bool_or(competes) over (partition by member_id, gymnast_id) as events_known,
               bool_or(has_meet or no_schedule) over (partition by member_id) as could_score
          from choices
    ),
    ranked as (
        select *, row_number() over (partition by member_id, event order by value desc nulls last, sort_order nulls last, spot) as place
          from known
         where could_score and (everyone or (healthy and (has_meet or no_schedule) and (competes or not events_known)))
    )
    insert into public.lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number, filled)
    select league_id, member_id, gymnast_id, event, p_season, p_week, true
      from ranked k
     where place <= up_count
       and not exists (select 1 from public.lineup_selections ls where ls.league_member_id = k.member_id
                          and ls.season_year = p_season and ls.week_number = p_week and ls.event = k.event)
    on conflict do nothing;
    get diagnostics n = row_count;
    return n;
end $function$;

-- Runs just after each hour. Weeks lock on the hour, so lineups are in within minutes. If the site was down it catches up, but only for
-- 72 hours after the lock, before the week's waivers change the rosters.
create function public.process_missed_lineups() returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l record; n int := 0;
    v_season int := public.current_season();
    -- From the lock times themselves, so it's on time after the clocks change too.
    v_week int := (select max(w) from generate_series(1, 20) w where public.lineup_lock_at(public.current_season(), w) <= now());
begin
    if v_week is null or now() > public.lineup_lock_at(v_season, v_week) + interval '72 hours' then
        return 0;
    end if;
    for l in select id from public.leagues where format <> 'solo' order by id loop
        begin
            -- Waits for waivers, trades and host moves, so a roster can't change halfway. "No key" because players saving a lineup
            -- right now hold a lock of their own on the league, and a full one would clash with it.
            perform 1 from public.leagues where id = l.id for no key update;
            n := n + public.fill_missed_lineups(l.id, v_season, v_week);
        exception when others then
            raise warning 'filling in lineups failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $function$;

-- Versus and Duel leagues never remove a team for missed lineups. This also turns off the warnings there.
create or replace function public.removes_inactive_teams(p_league bigint) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(l.remove_inactive, true) and l.trade_mode <> 'none' and l.format = 'solo'
       and (select count(*) from public.league_members m
             where m.league_id = l.id and m.is_playing and not public.team_is_removed(m.id)) >= 2
      from public.leagues l where l.id = p_league
$function$;

revoke all on function public.fill_missed_lineups(bigint, int, int), public.process_missed_lineups() from public, anon, authenticated;
commit;
