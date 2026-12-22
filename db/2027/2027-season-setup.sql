-- =============================================================
-- Gymcord Fantasy — 2027 season setup: meets, roster import, Week 0
-- Target: Supabase (Postgres). Run once in the SQL Editor, after schema.sql.
-- Idempotent where practical (if not exists / create or replace).
-- =============================================================
--
-- What this does:
--   1. Week numbering: meets before the first Friday lock (Jan 2-7 in 2027)
--      become Week 0 instead of clamping into Week 1. Decided Dec 20 2026:
--      those meets do NOT count toward fantasy team totals. Their scores
--      are still stored and still feed gymnast metrics (NQS etc.) — only
--      team scoring should filter to week_number >= 1.
--   2. Team-level meet calendar: ncaa_meets + ncaa_meet_teams. One row per
--      meet, one row per team in it. Entered/imported once per meet instead
--      of once per gymnast.
--   3. gymnast_meet_schedule becomes a VIEW derived from (2) + the active
--      roster, with the same columns the Lineups page already reads. The old
--      admin-curated table is kept (renamed) rather than dropped.
--   4. Roster import: a staging table plus apply_roster_import(season) that
--      updates returning gymnasts, moves unambiguous transfers, adds
--      freshmen, and marks gymnasts no longer on their team inactive.
--   Also: ncaa_team_aliases + resolve_ncaa_team() so differently spelled
--   team names (spreadsheet vs RTN) map to the same team.
-- =============================================================


-- ---------- 1. Week 0 for pre-lock meets ----------
-- Week 1 = first Friday on/after Jan 2 through the following Thursday.
-- Anything earlier in the season is Week 0 (does not count for fantasy).
create or replace function public.week_number_for_meet_date(meet_date date)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
    with season as (
        select make_date(extract(year from meet_date)::int, 1, 2) as season_start
    ),
    lock as (
        select season_start + ((5 - extract(dow from season_start)::int + 7) % 7) as first_friday
        from season
    )
    select case
        when meet_date < first_friday then 0
        else ((meet_date - first_friday) / 7) + 1
    end
    from lock;
$$;


-- ---------- Team name resolution ----------
-- Data sources spell teams differently ('SEMO' vs 'S.E. Missouri'). Resolve a
-- name to ncaa_teams by slug / short_name / name, then by alias.
create table if not exists public.ncaa_team_aliases (
    alias        text primary key,   -- stored lower-case
    ncaa_team_id bigint not null references public.ncaa_teams(id) on delete cascade
);
alter table public.ncaa_team_aliases enable row level security;
drop policy if exists "NCAA team aliases are publicly readable" on public.ncaa_team_aliases;
create policy "NCAA team aliases are publicly readable" on public.ncaa_team_aliases for select using (true);

create or replace function public.resolve_ncaa_team(p_name text)
returns bigint
language sql
stable
set search_path = public, pg_temp
as $$
    select coalesce(
        (select id from public.ncaa_teams
          where lower(trim(p_name)) in (lower(slug), lower(short_name), lower(name))
          order by (lower(short_name) = lower(trim(p_name))) desc, id limit 1),
        (select ncaa_team_id from public.ncaa_team_aliases where alias = lower(trim(p_name)))
    );
$$;


-- Road to Nationals / College Gym News spellings -> the names in ncaa_teams
-- (which follow the community roster spreadsheet).
insert into public.ncaa_team_aliases (alias, ncaa_team_id)
select lower(a.alias), t.id
from (values
    ('Centenary College', 'Centenary'), ('Cortland State', 'Cortland'), ('Ithaca College', 'Ithaca'),
    ('LIU', 'Long Island'), ('North Carolina State', 'NC State'), ('N.C. State', 'NC State'),
    ('Pennsylvania', 'Penn'), ('S.E. Missouri', 'SEMO'), ('Southeast Missouri', 'SEMO'),
    ('Simpson', 'Simpson College'), ('Southern Conn.', 'SCSU'), ('Southern Connecticut', 'SCSU'),
    ('Springfield College', 'Springfield'), ('Ursinus College', 'Ursinus'), ('ZUncommitted', 'Uncommitted')
) as a(alias, short_name)
join public.ncaa_teams t on t.short_name = a.short_name
on conflict (alias) do update set ncaa_team_id = excluded.ncaa_team_id;

-- The starter seed (seed-gymnasts.sql) calls California 'Cal' (slug 'cal');
-- every data source says 'California'.
insert into public.ncaa_team_aliases (alias, ncaa_team_id)
select 'california', id from public.ncaa_teams
where slug = 'cal'
  and not exists (select 1 from public.ncaa_teams where lower(short_name) = 'california')
on conflict (alias) do nothing;

-- ---------- 2. Team-level meet calendar ----------
create table if not exists public.ncaa_meets (
    id            bigint generated always as identity primary key,
    season_year   integer not null,
    meet_date     date not null,
    meet_time     text,            -- local start time as published, e.g. '7:00 PM ET'
    name          text,            -- e.g. 'Collegiate Quad', null for plain duals
    venue         text,            -- arena / city, informational
    host_team_id  bigint references public.ncaa_teams(id),  -- null = neutral site
    source_url    text,            -- where this row came from, for re-checking
    external_id   text unique,     -- e.g. 'rtn:32864' (Road to Nationals meet id), for idempotent re-imports
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);

-- Week is always derived from the date, never typed in by hand.
alter table public.ncaa_meets
    add column if not exists week_number integer
    generated always as (public.week_number_for_meet_date(meet_date)) stored;

alter table public.ncaa_meets add column if not exists external_id text unique;

create index if not exists idx_ncaa_meets_season_week on public.ncaa_meets(season_year, week_number);

create table if not exists public.ncaa_meet_teams (
    meet_id      bigint not null references public.ncaa_meets(id) on delete cascade,
    ncaa_team_id bigint not null references public.ncaa_teams(id),
    primary key (meet_id, ncaa_team_id)
);

create index if not exists idx_ncaa_meet_teams_team on public.ncaa_meet_teams(ncaa_team_id);

alter table public.ncaa_meets enable row level security;
alter table public.ncaa_meet_teams enable row level security;

drop policy if exists "NCAA meets are publicly readable" on public.ncaa_meets;
create policy "NCAA meets are publicly readable"
    on public.ncaa_meets for select using (true);
drop policy if exists "Admins manage NCAA meets" on public.ncaa_meets;
create policy "Admins manage NCAA meets"
    on public.ncaa_meets for all
    using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'))
    with check (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'));

drop policy if exists "NCAA meet teams are publicly readable" on public.ncaa_meet_teams;
create policy "NCAA meet teams are publicly readable"
    on public.ncaa_meet_teams for select using (true);
drop policy if exists "Admins manage NCAA meet teams" on public.ncaa_meet_teams;
create policy "Admins manage NCAA meet teams"
    on public.ncaa_meet_teams for all
    using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'))
    with check (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'));


-- ---------- 3. gymnast_meet_schedule as a derived view ----------
-- Keep the old hand-curated table around under a new name (only once).
do $$
begin
    if exists (
        select 1 from information_schema.tables
        where table_schema = 'public' and table_name = 'gymnast_meet_schedule' and table_type = 'BASE TABLE'
    ) then
        alter table public.gymnast_meet_schedule rename to gymnast_meet_schedule_legacy;
    end if;
end $$;

-- Same columns the frontend selects (lib/lineups.ts fetchMeetSchedule).
-- opponent: the other team(s), comma-separated. location: neutral sites
-- count as 'away' (NCAA NQS convention). meet_format: by team count;
-- 5+ team meets have no format label in the current UI, so null.
create or replace view public.gymnast_meet_schedule
with (security_invoker = true) as
select
    g.id                       as gymnast_id,
    m.season_year,
    m.week_number,
    m.meet_date,
    m.meet_time,
    coalesce(
        m.name,
        (select string_agg(t.short_name, ', ' order by t.short_name)
         from public.ncaa_meet_teams o
         join public.ncaa_teams t on t.id = o.ncaa_team_id
         where o.meet_id = m.id and o.ncaa_team_id <> mt.ncaa_team_id)
    )                          as opponent,
    case when m.host_team_id = mt.ncaa_team_id then 'home' else 'away' end as location,
    case (select count(*) from public.ncaa_meet_teams c where c.meet_id = m.id)
        when 2 then 'dual' when 3 then 'tri' when 4 then 'quad' else null
    end                        as meet_format,
    m.id                       as meet_id
from public.ncaa_meets m
join public.ncaa_meet_teams mt on mt.meet_id = m.id
join public.gymnasts g on g.ncaa_team_id = mt.ncaa_team_id and g.active;

comment on view public.gymnast_meet_schedule is
    'Per-gymnast schedule derived from ncaa_meets/ncaa_meet_teams + active roster. 0 rows in a week = bye, 2+ = double meet.';


-- ---------- 4. Roster import ----------
alter table public.gymnasts add column if not exists roster_season integer;  -- last season this gymnast appeared on an imported roster

-- Filled by 2027-roster-import.sql (or a CSV upload). team is resolved with
-- resolve_ncaa_team(). former_name: maiden/previous name, used for matching.
create table if not exists public.roster_import_staging (
    id          bigint generated always as identity primary key,
    season_year integer not null,
    team        text not null,
    full_name   text not null,
    first_name  text not null,
    last_name   text not null,
    class_year  text,          -- FR / SO / JR / SR / 5TH / R-SO ...; null if unknown
    former_name text,
    note        text
);
alter table public.roster_import_staging enable row level security;  -- no policies: SQL Editor only

create or replace view public.roster_import_unmatched_teams
with (security_invoker = true) as
select distinct s.season_year, s.team
from public.roster_import_staging s
where public.resolve_ncaa_team(s.team) is null;

-- Applies staged rows for one season. Matching per staged gymnast, in order:
--   1. same team + same full name (or former name)       -> returning gymnast
--   1b. same team + same last name, unique on both sides   -> renamed (nickname)
--   2. any other team + same full name, if exactly one    -> transfer: moved
--   3. otherwise                                          -> new gymnast (freshman etc.)
-- Only teams present in the staging data are touched, so gymnasts on teams
-- that weren't imported are never deactivated. Returns a one-row summary.
drop function if exists public.apply_roster_import(integer);
create function public.apply_roster_import(p_season integer)
returns table (returning_count integer, renamed integer, transferred integer, inserted_new integer, deactivated integer)
language plpgsql
set search_path = public, pg_temp
as $$
declare v_ret integer; v_ren integer; v_tr integer; v_ins integer; v_deact integer;
begin
    if exists (select 1 from public.roster_import_unmatched_teams where season_year = p_season) then
        raise exception 'Unmatched teams in roster_import_staging - see roster_import_unmatched_teams';
    end if;

    create temp table _staged on commit drop as
    select distinct on (public.resolve_ncaa_team(s.team), lower(s.full_name))
           public.resolve_ncaa_team(s.team) as team_id, s.full_name, s.first_name, s.last_name,
           s.class_year, lower(s.full_name) as k, lower(nullif(s.former_name, '')) as k_former,
           null::bigint as gymnast_id, null::text as how
    from public.roster_import_staging s
    where s.season_year = p_season;

    -- 1. Same team, current or former name.
    update _staged st set gymnast_id = g.id, how = 'returning'
    from public.gymnasts g
    where g.ncaa_team_id = st.team_id
      and lower(g.first_name || ' ' || g.last_name) in (st.k, st.k_former);

    -- 1b. Same team + same last name, first name differs (nickname, middle
    --     name added/dropped: 'Elizaveta' -> 'Liza'). Only when it is the
    --     single unmatched staged row AND the single unclaimed catalog
    --     gymnast with that team + last name.
    update _staged st set gymnast_id = m.id, how = 'renamed'
    from (
        select st2.team_id, lower(st2.last_name) as ln, min(g.id) as id
        from _staged st2
        join public.gymnasts g on g.ncaa_team_id = st2.team_id and lower(g.last_name) = lower(st2.last_name)
        where st2.gymnast_id is null
          and not exists (select 1 from _staged x where x.gymnast_id = g.id)
          and not exists (select 1 from _staged y where y.team_id = g.ncaa_team_id
                          and lower(g.first_name || ' ' || g.last_name) in (y.k, y.k_former))
        group by st2.team_id, lower(st2.last_name)
        having count(distinct g.id) = 1 and count(distinct st2.k) = 1
    ) m
    where st.gymnast_id is null and st.team_id = m.team_id and lower(st.last_name) = m.ln;

    -- 2. Transfers: unique name match on another team, not already claimed.
    update _staged st set gymnast_id = m.id, how = 'transfer'
    from (
        select st2.k, st2.team_id, min(g.id) as id
        from _staged st2
        join public.gymnasts g on lower(g.first_name || ' ' || g.last_name) in (st2.k, st2.k_former)
                              and g.ncaa_team_id <> st2.team_id
        where st2.gymnast_id is null
        group by st2.k, st2.team_id
        having count(*) = 1
    ) m
    where st.k = m.k and st.team_id = m.team_id
      and not exists (select 1 from _staged x where x.gymnast_id = m.id);

    update public.gymnasts g
       set ncaa_team_id = st.team_id,
           -- keep the catalog's first/last split unless the name changed
           first_name = case when lower(g.first_name || ' ' || g.last_name) = st.k then g.first_name else st.first_name end,
           last_name  = case when lower(g.first_name || ' ' || g.last_name) = st.k then g.last_name  else st.last_name  end,
           class_year = coalesce(st.class_year, g.class_year),
           active = true, roster_season = p_season
      from _staged st
     where st.gymnast_id = g.id;
    select count(*) filter (where how = 'returning'), count(*) filter (where how = 'renamed'),
           count(*) filter (where how = 'transfer')
      into v_ret, v_ren, v_tr from _staged;

    -- 3. New gymnasts.
    insert into public.gymnasts (ncaa_team_id, first_name, last_name, class_year, active, roster_season)
    select st.team_id, st.first_name, st.last_name, st.class_year, true, p_season
      from _staged st where st.gymnast_id is null;
    get diagnostics v_ins = row_count;

    -- Graduated / left: anyone on an imported team who isn't on this
    -- season's roster.
    update public.gymnasts g
       set active = false
     where g.active
       and g.roster_season is distinct from p_season
       and g.ncaa_team_id in (select distinct team_id from _staged);
    get diagnostics v_deact = row_count;

    return query select v_ret, v_ren, v_tr, v_ins, v_deact;
end $$;

revoke all on function public.apply_roster_import(integer) from public, anon, authenticated;
