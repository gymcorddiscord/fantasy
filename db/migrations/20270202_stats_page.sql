-- The new Gymnast stats page: every score of a season in one download, and where each gymnast was seen training.
-- Both follow the rules on the tables they read, so only signed-in members get anything (20270201_stats_for_members.sql).
-- Run this before the site that uses it goes up. An older site doesn't notice it.
begin;
set local lock_timeout = '3s';

-- The latest month each gymnast was seen training on an event, as a number (9 is September). No month means nobody has
-- spotted it yet, never that she isn't training. The page leaves training out until this table has rows.
create table public.gymnast_training (
    gymnast_id bigint not null references public.gymnasts (id) on delete cascade,
    season_year integer not null,
    vault smallint check (vault between 1 and 12),
    bars smallint check (bars between 1 and 12),
    beam smallint check (beam between 1 and 12),
    floor smallint check (floor between 1 and 12),
    primary key (gymnast_id, season_year)
);
alter table public.gymnast_training enable row level security;
revoke all on public.gymnast_training from public, anon, authenticated;
grant select on public.gymnast_training to authenticated;
grant all on public.gymnast_training to service_role;
create policy "Only signed-in members can read" on public.gymnast_training for select to authenticated using ((select public.may_read_leagues()));

-- One gymnast is [days she competed, vault, bars, beam, floor, NQS on each event]. A day counts from January 1 of the season
-- and a score is in ten-thousandths, so a whole season stays a small download. "teams" has the days each school competed, "training" the latest fall's months.
create function public.gymnast_season_scores(p_season integer) returns jsonb
language sql stable security invoker set search_path = '' as $$
    with s as (
        select gymnast_id, event, week_number, meet_date, max(score) as score
        from public.gymnast_event_scores_all
        where season_year = p_season and event <> 'aa'
        group by gymnast_id, event, week_number, meet_date
    ),
    g as (
        select gymnast_id,
            array_agg(distinct meet_date - make_date(p_season, 1, 1)) filter (where meet_date is not null) as days,
            array_agg((score * 10000)::int order by week_number, meet_date) filter (where event = 'vault') as vault,
            array_agg((score * 10000)::int order by week_number, meet_date) filter (where event = 'bars') as bars,
            array_agg((score * 10000)::int order by week_number, meet_date) filter (where event = 'beam') as beam,
            array_agg((score * 10000)::int order by week_number, meet_date) filter (where event = 'floor') as floor
        from s group by gymnast_id
    ),
    n as (
        select gymnast_id, jsonb_build_array(max(nqs) filter (where event = 'vault'), max(nqs) filter (where event = 'bars'),
            max(nqs) filter (where event = 'beam'), max(nqs) filter (where event = 'floor')) as nqs
        from public.gymnast_event_season_metrics
        where season_year = p_season and event <> 'aa'
        group by gymnast_id
    ),
    t as (
        select ncaa_team_id, array_agg(distinct meet_date - make_date(p_season, 1, 1)) as days
        from public.team_scores_in
        where season_year = p_season and meet_date is not null
        group by ncaa_team_id
    )
    select jsonb_build_object(
        'gymnasts', coalesce((select jsonb_object_agg(g.gymnast_id, jsonb_build_array(
            coalesce(g.days, '{}'), coalesce(g.vault, '{}'), coalesce(g.bars, '{}'), coalesce(g.beam, '{}'), coalesce(g.floor, '{}'), n.nqs
        )) from g left join n using (gymnast_id)), '{}'),
        'teams', coalesce((select jsonb_object_agg(ncaa_team_id, days) from t), '{}'),
        'training', coalesce((select jsonb_object_agg(gymnast_id, jsonb_build_array(vault, bars, beam, floor)) from public.gymnast_training
            where season_year = (select max(season_year) from public.gymnast_training)), '{}')
    );
$$;
revoke execute on function public.gymnast_season_scores(integer) from public, anon;
grant execute on function public.gymnast_season_scores(integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
