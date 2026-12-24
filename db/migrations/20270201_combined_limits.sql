-- A league can combine its draft limits: freshmen, any number of divisions and conferences, and one gymnast per school.
-- leagues.pool_limit holds the parts joined with "+", like 'freshmen+conference:SEC+conference:Big Ten' or 'division:I+one_per_school'.
-- A school in any of the picked divisions or conferences counts. The four values from before still mean the same, so existing leagues don't change.
-- Goes after 20270131_cancel_live_draft.sql, and after the site and the bot: pages from before this show an empty pool for the new values.
begin;
set local lock_timeout = '3s';

-- The schools still without a division, so a division limit doesn't leave them out.
update public.ncaa_teams set division = 'Div I' where division is null and name in ('Air Force', 'San Jose State', 'West Virginia');
update public.ncaa_teams set division = 'Div III' where division is null and name in ('Brockport', 'UW-Eau Claire', 'Winona State');

-- Whether a limit has this part.
create function public.pool_has(p_limit text, p_part text)
returns boolean language sql immutable as $function$
    select coalesce(p_part = any (string_to_array(p_limit, '+')), false)
$function$;

-- Every part is a real one, and none is there twice.
create function public.pool_limit_ok(p_limit text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select count(*) = count(distinct x) and count(*) between 1 and 40
           and bool_and(x in ('freshmen', 'one_per_school')
               or exists (select 1 from public.ncaa_teams t join public.gymnasts g on g.ncaa_team_id = t.id and g.active
                           where (x = 'conference:' || t.conference and t.conference <> 'Independent') or x = 'division:' || replace(t.division, 'Div ', '')))
      from unnest(string_to_array(p_limit, '+')) x
$function$;

-- The parts and their schools are looked up once, not for every gymnast: a draft reads this on every pick.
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

create or replace function public.pool_teams(p_limit text, p_roster_size integer)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when public.pool_has(p_limit, 'one_per_school') then
        coalesce((select count(*)::int as n from public.gymnasts where active and ncaa_team_id is not null
                     and id in (select p.id from public.pool_gymnasts(p_limit) p)
                   group by ncaa_team_id order by n desc offset p_roster_size - 1 limit 1), 0)
    else public.pool_size(p_limit) / p_roster_size end
$function$;

-- Replaces a piece of a function as it is now, and stops everything if that piece isn't there exactly this many times.
create or replace function pg_temp.limits_edit(p_fn regprocedure, p_from text, p_to text, p_times int default 1) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> p_times * length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.limits_edit('public.run_autodraft_internal(bigint)', '(select pool_limit from public.leagues where id = p_league) is distinct from ''one_per_school''', 'not public.pool_has((select pool_limit from public.leagues where id = p_league), ''one_per_school'')');
select pg_temp.limits_edit('public.run_autodraft_internal(bigint)', '(select pool_limit from public.leagues where id = p_league) = ''freshmen''', 'public.pool_has((select pool_limit from public.leagues where id = p_league), ''freshmen'')', 2);
select pg_temp.limits_edit('public.live_draft_autopick(bigint)', '(select pool_limit from public.leagues where id = p_league) is distinct from ''one_per_school''', 'not public.pool_has((select pool_limit from public.leagues where id = p_league), ''one_per_school'')');
select pg_temp.limits_edit('public.live_draft_autopick(bigint)', '(select pool_limit from public.leagues where id = p_league) = ''freshmen''', 'public.pool_has((select pool_limit from public.leagues where id = p_league), ''freshmen'')', 2);
select pg_temp.limits_edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', 'pool_limit = ''one_per_school''', 'public.pool_has(pool_limit, ''one_per_school'')');
select pg_temp.limits_edit('public.guard_league_pool()', 'pool_limit = ''one_per_school''', 'public.pool_has(pool_limit, ''one_per_school'')');
select pg_temp.limits_edit('public.same_school_teammate(bigint, bigint, bigint[])', 'l.pool_limit = ''one_per_school''', 'public.pool_has(l.pool_limit, ''one_per_school'')');
select pg_temp.limits_edit('public.guard_pool_limit()', 'new.pool_limit = ''one_per_school''', 'public.pool_has(new.pool_limit, ''one_per_school'')', 2);
select pg_temp.limits_edit('public.guard_pool_limit()', 'if new.pool_limit = ''conference:Independent'' or v_size = 0 then
        raise exception ''Pick a conference from the list''', 'if not public.pool_limit_ok(new.pool_limit) then
        raise exception ''Pick a conference or division from the list''');
-- Nothing that long is a real limit, so it stops before anyone's looked up.
select pg_temp.limits_edit('public.guard_pool_limit()', 'begin
    if v_changed and tg_op', 'begin
    if length(new.pool_limit) > 1000 then
        raise exception ''Pick a conference or division from the list'' using errcode = ''check_violation'';
    end if;
    if v_changed and tg_op');

revoke all on function public.pool_gymnasts(text), public.pool_has(text, text), public.pool_limit_ok(text) from public, anon, authenticated;
commit;
