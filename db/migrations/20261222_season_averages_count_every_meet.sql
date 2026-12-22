-- Live as migration season_averages_count_every_meet_v2 (Dec 22 2026)
create or replace view public.gymnast_event_scores_all with (security_invoker = true) as
with s as (
  select gymnast_id, season_year, week_number, event, score, meet_date, location from public.scores
  where meet_date is null or meet_date <= ((select public.app_now()))::date
  union all
  select w.gymnast_id, w.season_year, w.week_number, w.event, w.score, w.meet_date, w.location from public.gymnast_event_week_scores w
  where (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test')
    and not exists (select 1 from public.scores r where r.gymnast_id = w.gymnast_id and r.season_year = w.season_year
                    and r.week_number = w.week_number and r.event = w.event))
select gymnast_id, season_year, week_number, event, score, meet_date, location from s
union all
select gymnast_id, season_year, week_number, 'aa'::text, sum(score), meet_date, min(location) from s
group by gymnast_id, season_year, week_number, meet_date having count(*) = 4;
