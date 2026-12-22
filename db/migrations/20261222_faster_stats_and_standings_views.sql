-- Faster gymnast stats and standings. NOT APPLIED YET (written Dec 22 2026).
--
-- Both views keep the same name, columns and results, so the live site and the
-- test site pick up the speed without a code change. Safe to run more than once.
--
-- 1. gymnast_event_season_metrics scanned every score ever recorded five times
--    per request, even for one roster. It now makes one pass, and a filter on
--    gymnast or season reaches the scores table.
create or replace view public.gymnast_event_season_metrics
with (security_invoker = true) as
select s.gymnast_id,
       s.event,
       s.season_year,
       round(avg(s.score), 3) as average_score,
       round((percentile_cont(0.5) within group (order by s.score::double precision))::numeric, 3) as median_score,
       (array_agg(s.score order by s.week_number desc, s.meet_date desc nulls last))[1] as most_recent_score,
       max(s.week_number) as most_recent_week,
       max(s.score) as high_score,
       count(*) as meet_count,
       count(*) filter (where s.location = 'home') as home_count,
       count(*) filter (where s.location = 'away') as away_count,
       -- NQS: best three home and best three away, drop the highest, average the other five.
       case when count(*) filter (where s.location = 'home') >= 3 and count(*) filter (where s.location = 'away') >= 3
            then round((select (sum(x) - max(x)) / 5
                          from unnest((array_agg(s.score order by s.score desc) filter (where s.location = 'home'))[1:3]
                                   || (array_agg(s.score order by s.score desc) filter (where s.location = 'away'))[1:3]) x), 3)
       end as nqs,
       round(avg(s.score) filter (where s.location = 'home'), 3) as avg_home_score,
       round(avg(s.score) filter (where s.location = 'away'), 3) as avg_away_score,
       round((select avg(x)
                from unnest((array_agg(s.score order by s.week_number desc, s.meet_date desc nulls last))[1:3]) x), 3) as rolling3_score
  from public.gymnast_event_scores_all s
 group by s.gymnast_id, s.event, s.season_year;

-- 2. team_week_event_results (and team_week_scores on top of it) worked out
--    every league's lineups before keeping the one asked for, so standings
--    would slow down with each league that joins. Ranking within the league
--    lets the league filter apply first. A team is only ever in one league, so
--    the ranks are the same. The clock is also read once, not once per pick.
create or replace view public.team_week_event_results as
with picks as (
    select ls.league_id,
           ls.league_member_id,
           ls.season_year,
           ls.week_number,
           ls.event,
           ls.gymnast_id,
           s.score,
           r_1.count_score
      from public.lineup_selections ls
     cross join lateral public.league_rules_for_week(ls.league_id, ls.season_year, ls.week_number) r_1(up_count, count_score)
      left join public.gymnast_event_week_scores s
        on s.gymnast_id = ls.gymnast_id and s.season_year = ls.season_year
       and s.week_number = ls.week_number and s.event = ls.event
     where ls.week_number >= 1
       and ((select public.app_now()) >= public.lineup_lock_at(ls.season_year, ls.week_number)
            or exists (select 1 from public.league_members m
                        where m.id = ls.league_member_id and m.user_id = (select auth.uid())))
)
select r.league_id,
       r.league_member_id,
       r.season_year,
       r.week_number,
       r.event,
       r.gymnast_id,
       r.score,
       r.rank_in_event,
       (r.score is not null and r.rank_in_event <= r.count_score) as counted
  from (select p.*,
               row_number() over (partition by p.league_id, p.league_member_id, p.season_year, p.week_number, p.event
                                  order by p.score desc nulls last, p.gymnast_id) as rank_in_event
          from picks p) r;
