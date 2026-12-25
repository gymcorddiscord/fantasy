-- Undo for 20270301_listed_gymnasts.sql. Stops while a league uses a list. Take the list off that league first:
-- update public.leagues set pool_limit = null where pool_limit like '%only:%';   (not possible once its draft has started)
begin;
set local lock_timeout = '3s';
lock table public.leagues in share row exclusive mode; -- so nobody saves a list meanwhile
do $$
declare v text := pg_get_functiondef('public.guard_pool_limit()'::regprocedure);
begin
    if exists (select 1 from public.leagues where pool_limit like '%only:%') then
        raise exception 'Some leagues use a list of gymnasts. Change those first.';
    end if;
    if length(v) - length(replace(v, 'length(new.pool_limit) > 5000', '')) <> length('length(new.pool_limit) > 5000') then
        raise exception 'guard_pool_limit() has changed. Check it, then update this file.';
    end if;
    execute replace(v, 'length(new.pool_limit) > 5000', 'length(new.pool_limit) > 1000');
end $$;

create or replace function public.pool_limit_ok(p_limit text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select count(*) = count(distinct x) and count(*) between 1 and 40
           and bool_and(x in ('freshmen', 'one_per_school')
               or exists (select 1 from public.ncaa_teams t join public.gymnasts g on g.ncaa_team_id = t.id and g.active
                           where (x = 'conference:' || t.conference and t.conference <> 'Independent') or x = 'division:' || replace(t.division, 'Div ', '')))
      from unnest(string_to_array(p_limit, '+')) x
$function$;

create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $function$
    with parts as materialized (select string_to_array(p_limit, '+') as x),
    schools as materialized (
        select array(select t.id from public.ncaa_teams t
                      where 'conference:' || t.conference = any (x) or 'division:' || replace(t.division, 'Div ', '') = any (x)) as ids,
               coalesce('freshmen' = any (x), false) as freshmen,
               not exists (select 1 from unnest(x) y where y like 'conference:%' or y like 'division:%') as every_school
          from parts)
    select g.id from public.gymnasts g, schools s
     where (s.every_school or g.ncaa_team_id = any (s.ids))
        -- A redshirt counts with her class, like the class filter on the site.
       and (not s.freshmen or g.class_year ~* '^(R-)?FR$')
$function$;

revoke all on function public.pool_gymnasts(text), public.pool_limit_ok(text) from public, anon, authenticated;
commit;
