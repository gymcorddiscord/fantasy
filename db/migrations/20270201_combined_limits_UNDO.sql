-- Undo for 20270201_combined_limits.sql: a league has one draft limit again. Put the older site and bot back first.
-- Stops if a league uses a division or a combined limit. The divisions that were filled in stay.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.leagues where pool_limit like '%+%' or pool_limit like 'division:%') then
        raise exception 'Some leagues use a division or a combined limit. Change those first.';
    end if;
end $$;

-- Replaces a piece of a function as it is now, and stops everything if that piece isn't there exactly this many times.
create or replace function pg_temp.limits_edit(p_fn regprocedure, p_from text, p_to text, p_times int default 1) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> p_times * length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.limits_edit('public.guard_pool_limit()', '    if length(new.pool_limit) > 1000 then
        raise exception ''Pick a conference or division from the list'' using errcode = ''check_violation'';
    end if;
', '');
select pg_temp.limits_edit('public.guard_pool_limit()', 'if not public.pool_limit_ok(new.pool_limit) then
        raise exception ''Pick a conference or division from the list''', 'if new.pool_limit = ''conference:Independent'' or v_size = 0 then
        raise exception ''Pick a conference from the list''');
select pg_temp.limits_edit('public.guard_pool_limit()', 'public.pool_has(new.pool_limit, ''one_per_school'')', 'new.pool_limit = ''one_per_school''', 2);
select pg_temp.limits_edit('public.same_school_teammate(bigint, bigint, bigint[])', 'public.pool_has(l.pool_limit, ''one_per_school'')', 'l.pool_limit = ''one_per_school''');
select pg_temp.limits_edit('public.guard_league_pool()', 'public.pool_has(pool_limit, ''one_per_school'')', 'pool_limit = ''one_per_school''');
select pg_temp.limits_edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', 'public.pool_has(pool_limit, ''one_per_school'')', 'pool_limit = ''one_per_school''');
select pg_temp.limits_edit('public.live_draft_autopick(bigint)', 'public.pool_has((select pool_limit from public.leagues where id = p_league), ''freshmen'')', '(select pool_limit from public.leagues where id = p_league) = ''freshmen''', 2);
select pg_temp.limits_edit('public.live_draft_autopick(bigint)', 'not public.pool_has((select pool_limit from public.leagues where id = p_league), ''one_per_school'')', '(select pool_limit from public.leagues where id = p_league) is distinct from ''one_per_school''');
select pg_temp.limits_edit('public.run_autodraft_internal(bigint)', 'public.pool_has((select pool_limit from public.leagues where id = p_league), ''freshmen'')', '(select pool_limit from public.leagues where id = p_league) = ''freshmen''', 2);
select pg_temp.limits_edit('public.run_autodraft_internal(bigint)', 'not public.pool_has((select pool_limit from public.leagues where id = p_league), ''one_per_school'')', '(select pool_limit from public.leagues where id = p_league) is distinct from ''one_per_school''');

create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $function$
    select g.id from public.gymnasts g left join public.ncaa_teams t on t.id = g.ncaa_team_id
     where p_limit is null
        or p_limit = 'one_per_school'
        -- A redshirt counts with her class, like the class filter on the site.
        or (p_limit = 'freshmen' and g.class_year ~* '^(R-)?FR$')
        or 'conference:' || t.conference = p_limit
$function$;

create or replace function public.pool_teams(p_limit text, p_roster_size integer)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when p_limit = 'one_per_school' then
        coalesce((select count(*)::int as n from public.gymnasts where active and ncaa_team_id is not null
                   group by ncaa_team_id order by n desc offset p_roster_size - 1 limit 1), 0)
    else public.pool_size(p_limit) / p_roster_size end
$function$;

grant execute on function public.pool_gymnasts(text) to public, anon, authenticated;
drop function public.pool_limit_ok(text), public.pool_has(text, text);
commit;
