-- More ways to describe a group of gymnasts (v0.3.360), for theme rounds, theme wheels and a league's draft pool:
--   'home:Texas'       where she's from: California, Texas, Florida, Ohio, Pennsylvania or Canada
--   'stayed_home'      she competes in the state she's from
--   'mascot:cat'       her school's mascot: cat, bird, bear or dog
--   'same_initials'    her first and last name start with the same letter
-- In a theme, any of the states is enough, and so is any of the mascots, and they narrow down the other parts. In a draft pool
-- ('any:home:Texas,mascot:cat') being one of the types is enough, like the types before. pool_gymnasts() is still the only place that knows who fits.
--
-- A gymnast without a saved hometown is from nowhere. Real animals only, so no Thunderbirds or Blugolds.
-- Nothing changes for leagues there are now. Apply BEFORE the sites and the bot get v0.3.360, because their pages ask for these types.
-- Run it while no live draft is running. Slow drafts can go on. Undo: 20270514_more_themes_UNDO.sql.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

-- Facts about schools, which everyone can read already. A new school needs both filled in.
alter table public.ncaa_teams add column if not exists state text,
    add column if not exists mascot text check (mascot in ('cat', 'bird', 'bear', 'dog'));
update public.ncaa_teams t set state = s.state from (values
    ('Alabama', array['Alabama', 'Auburn']), ('Alaska', array['Alaska']), ('Arizona', array['Arizona', 'Arizona State']), ('Arkansas', array['Arkansas']),
    ('California', array['California', 'Sacramento State', 'San Jose State', 'Stanford', 'UC Davis', 'UCLA']), ('Colorado', array['Air Force', 'Denver']),
    ('Connecticut', array['Bridgeport', 'SCSU', 'Yale']), ('Florida', array['Florida']), ('Georgia', array['Georgia']), ('Idaho', array['Boise State']),
    ('Illinois', array['Greenville', 'Illinois', 'Illinois State', 'Northern Illinois']), ('Indiana', array['Ball State']), ('Iowa', array['Iowa', 'Simpson College']),
    ('Kentucky', array['Kentucky']), ('Louisiana', array['Centenary', 'LSU']), ('Maryland', array['Maryland', 'Towson']), ('Massachusetts', array['Springfield']),
    ('Michigan', array['Central Michigan', 'Eastern Michigan', 'Michigan', 'Michigan State', 'Western Michigan']),
    ('Minnesota', array['Gustavus Adolphus', 'Hamline', 'Minnesota', 'Winona State']), ('Missouri', array['Missouri', 'SEMO']), ('Nebraska', array['Nebraska']),
    ('New Hampshire', array['New Hampshire']), ('New Jersey', array['Rutgers']), ('New York', array['Brockport', 'Cornell', 'Cortland', 'Ithaca', 'Long Island', 'Utica']),
    ('North Carolina', array['NC State', 'North Carolina']), ('Ohio', array['Bowling Green', 'Kent State', 'Ohio State', 'Wilberforce']), ('Oklahoma', array['Oklahoma']),
    ('Oregon', array['Oregon State']), ('Pennsylvania', array['Penn', 'Penn State', 'Pittsburgh', 'Temple', 'Ursinus', 'West Chester']),
    ('Rhode Island', array['Brown', 'Rhode Island College']), ('South Carolina', array['Clemson']), ('Texas', array['Texas Woman''s']),
    ('Utah', array['BYU', 'Southern Utah', 'Utah', 'Utah State']), ('Virginia', array['William & Mary']), ('Washington', array['Washington']),
    ('West Virginia', array['West Virginia']), ('Wisconsin', array['UW-Eau Claire', 'UW-La Crosse', 'UW-Oshkosh', 'UW-Stout', 'UW-Whitewater'])
) s(state, schools) where t.short_name = any (s.schools);
update public.ncaa_teams t set mascot = m.mascot from (values
    ('cat', array['Arizona', 'Auburn', 'BYU', 'Clemson', 'Greenville', 'Gustavus Adolphus', 'Kentucky', 'LSU', 'Missouri', 'New Hampshire', 'Penn State', 'Pittsburgh', 'Springfield', 'Towson']),
    ('bird', array['Air Force', 'Ball State', 'Bowling Green', 'Brockport', 'Eastern Michigan', 'Illinois State', 'Iowa', 'Kent State', 'SCSU', 'SEMO', 'Temple', 'Texas Woman''s', 'Utah', 'UW-La Crosse', 'UW-Whitewater']),
    ('bear', array['Brown', 'California', 'Cornell', 'UCLA', 'Ursinus']),
    ('dog', array['Georgia', 'Northern Illinois', 'Washington', 'Wilberforce', 'Yale'])
) m(mascot, schools) where t.short_name = any (m.schools);

-- Whether she's this one type, for the types above.
create function public.is_extra_type(p_type text)
returns boolean language sql immutable as $$
    select coalesce(p_type in ('home:California', 'home:Texas', 'home:Florida', 'home:Ohio', 'home:Pennsylvania', 'home:Canada',
                               'mascot:cat', 'mascot:bird', 'mascot:bear', 'mascot:dog', 'stayed_home', 'same_initials'), false)
$$;
-- Everyone who's at least one of these types.
create function public.extra_type_gymnasts(p_types text[])
returns table (id bigint) language sql stable as $$
    select g.id from public.gymnasts g join public.ncaa_teams t on t.id = g.ncaa_team_id left join public.gymnast_facts f on f.gymnast_id = g.id
     where 'home:' || f.home_state = any (p_types)
        or 'home:Canada' = any (p_types) and f.home_state is null and f.home_country ~ '^Canada( |$)'
        or 'stayed_home' = any (p_types) and f.home_state = t.state
        or 'mascot:' || t.mascot = any (p_types)
        or 'same_initials' = any (p_types) and upper(left(trim(g.first_name), 1)) = upper(left(trim(g.last_name), 1))
$$;
revoke all on function public.is_extra_type(text), public.extra_type_gymnasts(text[]) from public, anon, authenticated;

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.edit('public.pool_gymnasts(text)', $a$               coalesce('transfers' = any (x), false) as transfers,$a$,
$b$               array(select y from unnest(x) y where y like 'home:%') as homes, array(select y from unnest(x) y where y like 'mascot:%') as mascots,
               coalesce('stayed_home' = any (x), false) as stayed, coalesce('same_initials' = any (x), false) as initials,
               coalesce('transfers' = any (x), false) as transfers,$b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$          from parts)
    select g.id from public.gymnasts g, schools s
$a$, $b$          from parts),
    -- Looked up once, not for every gymnast: this runs on every pick.
    extras as materialized (
        select case when exists (select 1 from unnest(s.kinds) k where public.is_extra_type(k)) then array(select e.id from public.extra_type_gymnasts(s.kinds) e) else '{}' end as kinds,
               case when s.homes <> '{}' then array(select e.id from public.extra_type_gymnasts(s.homes) e) end as homes,
               case when s.mascots <> '{}' then array(select e.id from public.extra_type_gymnasts(s.mascots) e) end as mascots,
               case when s.stayed then array(select e.id from public.extra_type_gymnasts('{stayed_home}') e) end as stayed,
               case when s.initials then array(select e.id from public.extra_type_gymnasts('{same_initials}') e) end as initials
          from schools s)
    select g.id from public.gymnasts g, schools s, extras e
$b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$where f.elite))
       and (not s.injured$a$,
$b$where f.elite)
            or g.id = any (e.kinds))
       and (s.homes = '{}' or g.id = any (e.homes))
       and (s.mascots = '{}' or g.id = any (e.mascots))
       and (not s.stayed or g.id = any (e.stayed))
       and (not s.initials or g.id = any (e.initials))
       and (not s.injured$b$);
select pg_temp.edit('public.pool_limit_ok(text)', $a$bool_and(k in ($a$, $b$bool_and(public.is_extra_type(k) or k in ($b$);
select pg_temp.edit('public.theme_ok(text)', $a$bool_and(x in ($a$, $b$bool_and(public.is_extra_type(x) or x in ($b$);
commit;
