-- Made-up 2027 scores (for test dates on the test site) move out of the real
-- scores table. The live site can't show or count them, and real scores can't
-- collide with them. The test site still sees them, until a real score exists
-- for that gymnast, event and week.
create table public.sample_scores (like public.scores including defaults);
alter table public.sample_scores alter column id drop default;
alter table public.sample_scores add primary key (id);
create index sample_scores_week_lookup on public.sample_scores (season_year, week_number, gymnast_id, event);
alter table public.sample_scores enable row level security;  -- no policies: read only through the view below
revoke all on public.sample_scores from anon, authenticated;
comment on table public.sample_scores is 'Made-up scores for test dates. Only the test site sees them, through gymnast_event_week_scores.';

with moved as (
    delete from public.scores
    where season_year = 2027 and import_batch_id is null
      and (meet_name is null or meet_name = 'QA MOCK')
      and meet_date between '2027-01-08' and '2027-01-17'
    returning *
)
insert into public.sample_scores select * from moved;

create or replace view public.gymnast_event_week_scores as
select gymnast_id, season_year, week_number, event,
       max(score) as score, min(meet_date) as meet_date, min(location) as location
from (
    select gymnast_id, season_year, week_number, event, score, meet_date, location
    from public.scores
    union all
    select m.gymnast_id, m.season_year, m.week_number, m.event, m.score, m.meet_date, m.location
    from public.sample_scores m
    where (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test')
      and not exists (
          select 1 from public.scores r
          where r.gymnast_id = m.gymnast_id and r.season_year = m.season_year
            and r.week_number = m.week_number and r.event = m.event)
) s
where meet_date is null or meet_date <= (select public.app_now())::date
group by gymnast_id, season_year, week_number, event;
