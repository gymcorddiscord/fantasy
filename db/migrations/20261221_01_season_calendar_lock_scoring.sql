-- 2026-12-21: season calendar, database lineup lock, hidden picks until lock,
-- UP cap, best-score-of-week rule, team weekly scoring, QA time travel.
-- Backward compatible with the stable site: only adds functions/views/rules.

-- ===== QA time travel (test accounts + admins only) =========================
-- Lets the test site rehearse the in-season experience in December. A user
-- with a row here sees the season (locks, visibility) as if the clock were
-- shifted by `offset_interval`. Only admins and @gymcord.test QA accounts
-- can set one, through set_time_travel(). Everyone else always gets now().
create table if not exists public.qa_time_travel (
    user_id uuid primary key references auth.users (id) on delete cascade,
    offset_interval interval not null,
    updated_at timestamptz not null default now()
);
alter table public.qa_time_travel enable row level security;
drop policy if exists "Own time travel is readable" on public.qa_time_travel;
create policy "Own time travel is readable" on public.qa_time_travel for select using (user_id = auth.uid());

create or replace function public.app_now()
returns timestamptz language sql stable security definer set search_path = public, pg_temp as $$
    select now() + coalesce((select offset_interval from public.qa_time_travel where user_id = auth.uid()), interval '0')
$$;

create or replace function public.set_time_travel(p_as_of timestamptz)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
       and not exists (select 1 from auth.users u where u.id = auth.uid() and u.email like '%@gymcord.test') then
        raise exception 'Time travel is only for admins and QA accounts' using errcode = '42501';
    end if;
    if p_as_of is null then
        delete from public.qa_time_travel where user_id = auth.uid();
    else
        insert into public.qa_time_travel (user_id, offset_interval) values (auth.uid(), p_as_of - now())
        on conflict (user_id) do update set offset_interval = excluded.offset_interval, updated_at = now();
    end if;
    return public.app_now();
end $$;

-- ===== Season calendar =====================================================
-- Fixed rules (PRD 12.3): season starts Jan 2; lineups lock every Friday
-- 9:00 AM America/New_York; Week 1 locks on the first Friday on/after Jan 2.
create or replace function public.season_first_friday(p_season int)
returns date language sql immutable set search_path = public, pg_temp as $$
    select make_date(p_season, 1, 2) + ((5 - extract(dow from make_date(p_season, 1, 2))::int + 7) % 7)
$$;

create or replace function public.lineup_lock_at(p_season int, p_week int)
returns timestamptz language sql stable set search_path = public, pg_temp as $$
    select ((public.season_first_friday(p_season) + (greatest(p_week, 1) - 1) * 7)::timestamp + time '09:00')
           at time zone 'America/New_York'
$$;

create or replace function public.current_season()
returns int language sql stable set search_path = public, pg_temp as $$
    select case when extract(month from (public.app_now() at time zone 'America/New_York')) >= 7
                then extract(year from (public.app_now() at time zone 'America/New_York'))::int + 1
                else extract(year from (public.app_now() at time zone 'America/New_York'))::int end
$$;

create or replace function public.current_lineup_week(p_season int default null)
returns int language sql stable set search_path = public, pg_temp as $$
    select case when public.app_now() < public.lineup_lock_at(coalesce(p_season, public.current_season()), 1) then 1
                else floor(extract(epoch from (public.app_now() - public.lineup_lock_at(coalesce(p_season, public.current_season()), 1))) / (7 * 86400))::int + 2 end
$$;

create or replace function public.is_week_locked(p_season int, p_week int)
returns boolean language sql stable set search_path = public, pg_temp as $$
    select public.app_now() >= public.lineup_lock_at(p_season, p_week)
$$;

grant execute on function public.app_now(), public.season_first_friday(int), public.lineup_lock_at(int, int),
    public.current_season(), public.current_lineup_week(int), public.is_week_locked(int, int) to anon, authenticated;
grant execute on function public.set_time_travel(timestamptz) to authenticated;

-- ===== Double-meet rule: best score of the week counts (PRD 10.2) ==========
create or replace view public.gymnast_event_week_scores as
 select gymnast_id, season_year, week_number, event,
        max(score) as score,
        min(meet_date) as meet_date,
        min(location) as location
   from public.scores
  group by gymnast_id, season_year, week_number, event;

-- ===== Lineup lock + integrity ============================================
create unique index if not exists lineup_selections_unique_pick
    on public.lineup_selections (league_member_id, season_year, week_number, gymnast_id, event);
create index if not exists lineup_selections_league_week on public.lineup_selections (league_id, season_year, week_number);
create index if not exists scores_week_lookup on public.scores (season_year, week_number, gymnast_id, event);

drop policy if exists "Users can select gymnasts for their own team's lineup" on public.lineup_selections;
create policy "Users can select gymnasts for their own team's lineup" on public.lineup_selections
    for insert with check (
        week_number >= 1
        and public.app_now() < public.lineup_lock_at(season_year, week_number)
        and exists (select 1 from public.league_members m
                     where m.id = lineup_selections.league_member_id and m.user_id = auth.uid()
                       and m.league_id = lineup_selections.league_id)
        and exists (select 1 from public.roster_gymnasts r
                     where r.league_member_id = lineup_selections.league_member_id and r.gymnast_id = lineup_selections.gymnast_id)
    );

drop policy if exists "Users can deselect gymnasts from their own team's lineup" on public.lineup_selections;
create policy "Users can deselect gymnasts from their own team's lineup" on public.lineup_selections
    for delete using (
        public.app_now() < public.lineup_lock_at(season_year, week_number)
        and exists (select 1 from public.league_members m
                     where m.id = lineup_selections.league_member_id and m.user_id = auth.uid())
    );

-- Other teams' picks stay hidden until that week locks (PRD 3.3).
drop policy if exists "Lineup selections are publicly readable" on public.lineup_selections;
drop policy if exists "Lineup selections visible to owner, or to everyone once locked" on public.lineup_selections;
create policy "Lineup selections visible to owner, or to everyone once locked" on public.lineup_selections
    for select using (
        public.app_now() >= public.lineup_lock_at(season_year, week_number)
        or exists (select 1 from public.league_members m
                    where m.id = lineup_selections.league_member_id and m.user_id = auth.uid())
    );

-- UP cap per apparatus, enforced server-side.
create or replace function public.enforce_lineup_up_cap()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_up int; v_count int;
begin
    select up_count into v_up from public.leagues where id = new.league_id;
    select count(*) into v_count from public.lineup_selections
     where league_member_id = new.league_member_id and season_year = new.season_year
       and week_number = new.week_number and event = new.event;
    if v_count >= v_up then
        raise exception 'Only % gymnasts can be up on % each week', v_up, new.event using errcode = 'check_violation';
    end if;
    return new;
end $$;
drop trigger if exists lineup_selections_up_cap on public.lineup_selections;
create trigger lineup_selections_up_cap before insert on public.lineup_selections
    for each row execute function public.enforce_lineup_up_cap();

-- When a gymnast leaves a roster, drop her from every not-yet-locked lineup.
create or replace function public.cleanup_lineups_on_roster_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    delete from public.lineup_selections
     where league_member_id = old.league_member_id and gymnast_id = old.gymnast_id
       and now() < public.lineup_lock_at(season_year, week_number);
    return old;
end $$;
drop trigger if exists roster_gymnasts_cleanup_lineups on public.roster_gymnasts;
create trigger roster_gymnasts_cleanup_lineups after delete on public.roster_gymnasts
    for each row execute function public.cleanup_lineups_on_roster_delete();

-- ===== Public display names (owner column on standings) ====================
create or replace view public.public_profiles as
    select id, display_name from public.profiles;
grant select on public.public_profiles to anon, authenticated;

-- ===== Team weekly scoring (PRD 10.1-10.4) =================================
-- One row per selected (gymnast, event) with her best score that week and
-- whether it counted (top COUNT per apparatus). Picks for a week that hasn't
-- locked are only visible to the team's own owner.
create or replace view public.team_week_event_results as
with picks as (
    select ls.league_id, ls.league_member_id, ls.season_year, ls.week_number, ls.event, ls.gymnast_id,
           s.score, l.count_score
      from public.lineup_selections ls
      join public.leagues l on l.id = ls.league_id
      left join public.gymnast_event_week_scores s
             on s.gymnast_id = ls.gymnast_id and s.season_year = ls.season_year
            and s.week_number = ls.week_number and s.event = ls.event
     where ls.week_number >= 1
       and (public.app_now() >= public.lineup_lock_at(ls.season_year, ls.week_number)
            or exists (select 1 from public.league_members m where m.id = ls.league_member_id and m.user_id = auth.uid()))
)
select league_id, league_member_id, season_year, week_number, event, gymnast_id, score,
       rank_in_event, (score is not null and rank_in_event <= count_score) as counted
  from (select p.*, row_number() over (partition by league_member_id, season_year, week_number, event
                                       order by score desc nulls last, gymnast_id) as rank_in_event
          from picks p) r;

create or replace view public.team_week_scores as
select league_id, league_member_id, season_year, week_number,
       coalesce(sum(score) filter (where counted), 0)::numeric(7,3) as total,
       coalesce(sum(score) filter (where counted and event = 'vault'), 0)::numeric(7,3) as vault_total,
       coalesce(sum(score) filter (where counted and event = 'bars'), 0)::numeric(7,3) as bars_total,
       coalesce(sum(score) filter (where counted and event = 'beam'), 0)::numeric(7,3) as beam_total,
       coalesce(sum(score) filter (where counted and event = 'floor'), 0)::numeric(7,3) as floor_total,
       coalesce(sum(score) filter (where not counted and score is not null), 0)::numeric(7,3) as dropped_total,
       count(*) filter (where counted) as counted_count,
       count(*) filter (where score is not null) as scored_count,
       count(*) as selection_count
  from public.team_week_event_results
 group by league_id, league_member_id, season_year, week_number;

grant select on public.team_week_event_results, public.team_week_scores to anon, authenticated;
