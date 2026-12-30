-- More ways to describe a group of gymnasts, for "every team has one of each" and for theme rounds. They're parts of the same
-- text as leagues.pool_limit, and pool_gymnasts() is still the only place that knows who fits:
--   'class:SO', 'class:JR', 'class:SR', 'class:5TH'   her year (a redshirt counts with her class). 'freshmen' is the first one.
--   'events:4' to 'events:1'                          how many events she has a season average on
--   'transfers', 'abroad', 'elite', 'injured'         ever moved to another college, from outside the US, former elite, injured now
-- Parts of one kind add up and different kinds narrow it down: 'class:JR+class:SR+conference:SEC' is SEC juniors and seniors.
--
-- A league's own draft pool can't use the new parts: pool_limit_ok() still refuses them, because the site can't show such a pool.
-- To add a kind: a line in pool_gymnasts() and one in theme_ok(). Undo: 20270407_themes_UNDO.sql.
begin;
set local lock_timeout = '3s';

-- From lib/transfers.json. When that file is refreshed, refresh this too.
create table public.gymnast_transfers (gymnast_id bigint primary key references public.gymnasts (id) on delete cascade);
alter table public.gymnast_transfers enable row level security;
revoke all on public.gymnast_transfers from public, anon, authenticated;
insert into public.gymnast_transfers
select id from public.gymnasts where id in (
    111, 135, 137, 138, 144, 153, 154, 159, 160, 172, 174, 176, 178, 179, 191, 197, 198, 205, 212, 262,
    264, 274, 275, 276, 384, 388, 392, 425, 441, 443, 452, 453, 502, 508, 520, 538, 558, 564, 580, 605,
    617, 634, 647, 649, 718, 723, 730, 738, 739, 740, 756, 758, 760, 825, 845, 877, 883, 884, 887, 890,
    902, 906, 908, 910, 911, 914, 915, 947, 952, 953, 975, 985, 986, 1026, 1030, 1031, 1032, 1034, 1036, 1037,
    1053, 1054, 1064, 1070, 1108, 1110, 1113, 1115, 1172, 1173, 1189, 1201, 1220, 1227, 1238, 1251, 1265, 1277, 1290, 1294,
    1314, 1320, 1326, 1329, 1342, 1344, 1348, 1349, 1427, 1428, 1453, 1454, 1487, 1497, 1498, 1513, 1514, 1516, 1553, 1594,
    1610, 1627, 1647, 1662, 1666, 1764, 1798, 1819, 1880, 1884, 1888, 1900, 1901, 1902, 1904, 2241, 2243, 2249, 2261, 2266,
    2267, 2273
);

create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $$
    with parts as materialized (select string_to_array(p_limit, '+') as x),
    schools as materialized (
        select array(select t.id from public.ncaa_teams t
                      where 'conference:' || t.conference = any (x) or 'division:' || replace(t.division, 'Div ', '') = any (x) or 'school:' || t.short_name = any (x)) as ids,
               array(select case y when 'freshmen' then 'FR' else substr(y, 7) end from unnest(x) y where y = 'freshmen' or y like 'class:%') as years,
               array(select substr(y, 8) from unnest(x) y where y like 'events:%') as events,
               coalesce('transfers' = any (x), false) as transfers, coalesce('abroad' = any (x), false) as abroad,
               coalesce('elite' = any (x), false) as elite, coalesce('injured' = any (x), false) as injured,
               not exists (select 1 from unnest(x) y where y like 'conference:%' or y like 'division:%' or y like 'school:%') as every_school,
               not exists (select 1 from unnest(x) y where y like 'only:%') as no_list,
               (select string_to_array(substr(y, 6), ',')::bigint[] from unnest(x) y where y ~ '^only:[0-9]{1,9}(,[0-9]{1,9})*$' limit 1) as listed
          from parts)
    select g.id from public.gymnasts g, schools s
     where (s.every_school or g.ncaa_team_id = any (s.ids))
       and (s.no_list or g.id = any (s.listed))
        -- A redshirt counts with her class, like the class filter on the site.
       and (s.years = '{}' or regexp_replace(upper(g.class_year), '^R-', '') = any (s.years))
       and (s.events = '{}' or num_nonnulls(g.vault_avg, g.bars_avg, g.beam_avg, g.floor_avg)::text = any (s.events))
       and (not s.injured or g.injury_status <> 'healthy')
       and (not s.transfers or g.id in (select t.gymnast_id from public.gymnast_transfers t))
       and (not s.abroad or g.id in (select f.gymnast_id from public.gymnast_facts f where f.home_state is null and f.home_country is not null))
       and (not s.elite or g.id in (select f.gymnast_id from public.gymnast_facts f where f.elite))
$$;

-- When someone was injured, so "injured when the draft started or since" can be asked for any league. A row without an end is now.
create table public.gymnast_injuries (
    id bigint generated always as identity primary key,
    gymnast_id bigint not null references public.gymnasts (id) on delete cascade,
    started_at timestamptz not null default now(),
    ended_at timestamptz
);
alter table public.gymnast_injuries enable row level security;
revoke all on public.gymnast_injuries from public, anon, authenticated;
create index gymnast_injuries_gymnast on public.gymnast_injuries (gymnast_id);
insert into public.gymnast_injuries (gymnast_id) select id from public.gymnasts where injury_status <> 'healthy';

create function public.note_injury()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if new.injury_status = 'healthy' then
        update public.gymnast_injuries set ended_at = now() where gymnast_id = new.id and ended_at is null;
    elsif not exists (select 1 from public.gymnast_injuries where gymnast_id = new.id and ended_at is null) then
        insert into public.gymnast_injuries (gymnast_id) values (new.id);
    end if;
    return null;
end $$;
create trigger gymnasts_note_injury after insert or update of injury_status on public.gymnasts for each row execute function public.note_injury();

-- Everyone who was injured at this moment or at any time since.
create function public.injured_since(p_at timestamptz)
returns table (id bigint) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select distinct i.gymnast_id from public.gymnast_injuries i where i.ended_at is null or i.ended_at >= p_at
$$;
revoke all on function public.note_injury(), public.injured_since(timestamptz) from public, anon, authenticated;

-- Whether this is a theme the site knows: one or more of the parts above, or anything a draft pool can be except one per school and leftovers.
create function public.theme_ok(p_theme text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    -- Too long is out before anything else is looked at.
    select case when length(p_theme) > 5000 or cardinality(string_to_array(p_theme, '+')) > 120 then false else (
    select coalesce(count(*) = count(distinct x)
           and bool_and(x in ('class:SO', 'class:JR', 'class:SR', 'class:5TH', 'events:4', 'events:3', 'events:2', 'events:1', 'transfers', 'abroad', 'elite', 'injured')
                        or (x not in ('one_per_school', 'leftovers') and public.pool_limit_ok(x))), false)
      from unnest(string_to_array(p_theme, '+')) x) end
$$;

-- Who fits each of these themes, for the site's pages. Members only, like the facts some of them come from.
create function public.theme_gymnasts(p_themes text[])
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
    if not public.may_read_leagues() then raise exception 'Log in first' using errcode = '42501'; end if;
    if cardinality(p_themes) > 30 or exists (select 1 from unnest(p_themes) t where not public.theme_ok(t)) then
        raise exception 'Pick a theme from the list' using errcode = 'check_violation';
    end if;
    return (select coalesce(jsonb_object_agg(t, (select coalesce(jsonb_agg(g.id order by g.id), '[]') from public.gymnasts g
                                                  where g.active and g.id in (select p.id from public.pool_gymnasts(t) p))), '{}') from unnest(p_themes) t);
end $$;
revoke all on function public.theme_ok(text), public.theme_gymnasts(text[]) from public, anon, authenticated;
grant execute on function public.theme_gymnasts(text[]) to authenticated;
notify pgrst, 'reload schema';
commit;
