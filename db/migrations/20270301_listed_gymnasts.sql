-- A league's draft pool can be a list of gymnasts: a part of leagues.pool_limit like 'only:12,34,56', with their ids.
-- It works together with the other parts, and every rule that follows the draft pool follows it: drafts, waivers, trades, host moves and how many teams fit.
-- Leagues without such a list don't change. Goes after 20270201_combined_limits.sql. The site from before this keeps working: it shows everyone, and the database refuses whoever isn't on the list.
begin;
set local lock_timeout = '3s';

-- Every part is a real one, and none is there twice. A list has only real gymnasts, each once.
create or replace function public.pool_limit_ok(p_limit text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select count(*) = count(distinct x) and count(*) between 1 and 40 and count(*) filter (where x like 'only:%') <= 1
           and bool_and(case when x like 'only:%' then
                   case when x ~ '^only:[0-9]{1,9}(,[0-9]{1,9})*$' then
                       (select count(*) = count(distinct i.id) and count(*) = count(g.id)
                          from unnest(string_to_array(substr(x, 6), ',')::bigint[]) i(id) left join public.gymnasts g on g.id = i.id)
                   else false end
               else x in ('freshmen', 'one_per_school')
                   or exists (select 1 from public.ncaa_teams t join public.gymnasts g on g.ncaa_team_id = t.id and g.active
                               where (x = 'conference:' || t.conference and t.conference <> 'Independent') or x = 'division:' || replace(t.division, 'Div ', '')) end)
      from unnest(string_to_array(p_limit, '+')) x
$function$;

-- The parts, the schools and the list are read once, not for every gymnast. A list that isn't written right lets nobody in.
create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $function$
    with parts as materialized (select string_to_array(p_limit, '+') as x),
    schools as materialized (
        select array(select t.id from public.ncaa_teams t
                      where 'conference:' || t.conference = any (x) or 'division:' || replace(t.division, 'Div ', '') = any (x)) as ids,
               coalesce('freshmen' = any (x), false) as freshmen,
               not exists (select 1 from unnest(x) y where y like 'conference:%' or y like 'division:%') as every_school,
               not exists (select 1 from unnest(x) y where y like 'only:%') as no_list,
               (select string_to_array(substr(y, 6), ',')::bigint[] from unnest(x) y where y ~ '^only:[0-9]{1,9}(,[0-9]{1,9})*$' limit 1) as listed
          from parts)
    select g.id from public.gymnasts g, schools s
     where (s.every_school or g.ncaa_team_id = any (s.ids))
       and (s.no_list or g.id = any (s.listed))
        -- A redshirt counts with her class, like the class filter on the site.
       and (not s.freshmen or g.class_year ~* '^(R-)?FR$')
$function$;

-- Room for about 1,000 gymnasts.
do $$
declare v text := pg_get_functiondef('public.guard_pool_limit()'::regprocedure);
begin
    if length(v) - length(replace(v, 'length(new.pool_limit) > 1000', '')) <> length('length(new.pool_limit) > 1000') then
        raise exception 'guard_pool_limit() has changed. Check it, then update this file.';
    end if;
    execute replace(v, 'length(new.pool_limit) > 1000', 'length(new.pool_limit) > 5000');
end $$;

revoke all on function public.pool_gymnasts(text), public.pool_limit_ok(text) from public, anon, authenticated;
commit;
