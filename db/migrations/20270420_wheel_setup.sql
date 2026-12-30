-- Hosts choose who's on the wheel. A new wheel starts with only Division I in the draft pool, and without injured gymnasts or
-- anyone who has no scores from last season (leagues.wheel_ready_only, from 20270415_wheel_ready_only.sql).
--   * wheel_settings() has a third choice for it. Turning a wheel on without that choice turns it on.
--   * Turning a wheel on limits the draft pool to Division I when it had no limit, and every theme round still has someone in it. Hosts change that in League settings.
--   * With a gymnast wheel, a draft pool that's too small without them is refused while the league is being set up. At a school,
--     people can pick anyone (20270419_wheel_pick_anyone.sql).
-- Leagues that have a wheel already keep what they have, and so do drafts without one.
-- Needs 20270416_round_themes.sql and 20270419_wheel_pick_anyone.sql. Run it while no live draft is running. Undo: 20270420_wheel_setup_UNDO.sql.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

grant insert (wheel_ready_only) on public.leagues to authenticated;   -- changing it goes through wheel_settings()

-- Why a draft pool is too small for a wheel that leaves them out, or null when it isn't. Everyone is always enough.
create function public.wheel_pool_problem(p_limit text, p_roster_size int, p_teams int) returns text
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_sizes int[]; v_left int;
begin
    if p_limit is null then return null; end if;
    select array_agg(n order by n desc), sum(n) into v_sizes, v_left from (
        select count(*)::int as n from public.gymnasts g
         where g.active and g.id in (select p.id from public.pool_gymnasts(p_limit) p) and not public.wheel_sits_out(g)
         group by g.ncaa_team_id) x;
    if public.pool_has(p_limit, 'one_per_school') then
        if coalesce(v_sizes[p_roster_size], 0) >= p_teams then return null; end if;
        return format('The wheel leaves out injured gymnasts and anyone without scores from last season, except freshmen. Without them, there aren''t enough schools for %s teams of %s.', p_teams, p_roster_size);
    end if;
    if coalesce(v_left, 0) >= p_teams * p_roster_size then return null; end if;
    return format('The wheel leaves out injured gymnasts and anyone without scores from last season, except freshmen. That leaves %s in this draft pool, and %s teams of %s need %s.',
                  coalesce(v_left, 0), p_teams, p_roster_size, p_teams * p_roster_size);
end $$;
revoke all on function public.wheel_pool_problem(text, int, int) from public, anon, authenticated;

drop function public.wheel_settings(bigint, text);
create function public.wheel_settings(p_league bigint, p_wheel text, p_ready_only boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    l public.leagues;
    v_teams int;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then raise exception 'The draft has already started' using errcode = 'check_violation'; end if;
    select * into l from public.leagues where id = p_league;
    if p_wheel is null then
        p_ready_only := null;
    elsif l.draft_wheel is null then
        -- What a new wheel starts with, where there's room for it.
        select greatest(2, count(*)) into v_teams from public.league_members where league_id = p_league and is_playing;
        if l.pool_limit is null and public.pool_teams('division:I', l.roster_size) >= v_teams
           and not exists (select 1 from jsonb_array_elements(l.round_themes) r where r ? 't' and not exists (
                   select 1 from public.theme_fits(p_league, r ->> 't') f join public.pool_gymnasts('division:I') p on p.id = f.id join public.gymnasts g on g.id = f.id and g.active)) then l.pool_limit := 'division:I'; end if;
        p_ready_only := coalesce(p_ready_only, p_wheel <> 'gymnast' or public.wheel_pool_problem(l.pool_limit, l.roster_size, v_teams) is null);
    elsif p_wheel = 'gymnast' and l.draft_wheel <> 'gymnast' then
        select greatest(2, count(*)) into v_teams from public.league_members where league_id = p_league and is_playing;
        p_ready_only := coalesce(p_ready_only, l.wheel_ready_only and public.wheel_pool_problem(l.pool_limit, l.roster_size, v_teams) is null);
    else
        p_ready_only := coalesce(p_ready_only, l.wheel_ready_only);
    end if;
    update public.leagues set draft_wheel = p_wheel, wheel_ready_only = p_ready_only, pool_limit = l.pool_limit where id = p_league;
    return public.live_draft_view(p_league, null, null);
end $$;
revoke all on function public.wheel_settings(bigint, text, boolean) from public, anon;
grant execute on function public.wheel_settings(bigint, text, boolean) to authenticated;

-- A pool that's too small without them is refused while setting up. A slow draft starts by itself, so that one goes on.
select pg_temp.edit('public.guard_pool_limit()', $e$    return new;
end $function$$e$,
    $e$    if new.draft_wheel = 'gymnast' and new.wheel_ready_only and new.autodraft_completed_at is null then
        v_name := public.wheel_pool_problem(new.pool_limit, new.roster_size, v_teams);
        if v_name is not null then raise exception '%', v_name using errcode = 'check_violation'; end if;
    end if;
    return new;
end $function$$e$);
select pg_temp.edit('public.guard_draft_wheel()', $e$if new.draft_wheel is distinct from old.draft_wheel
$e$,
    $e$if (new.draft_wheel, new.wheel_ready_only) is distinct from (old.draft_wheel, old.wheel_ready_only)
$e$);
select pg_temp.edit('public.guard_draft_wheel()', $e$    return new;
$e$,
    $e$    if new.draft_wheel = 'gymnast' and new.wheel_ready_only and (old.draft_wheel is distinct from 'gymnast' or old.wheel_ready_only is not true) and public.wheel_pool_problem(new.pool_limit, new.roster_size, (select greatest(2, count(*))::int from public.league_members where league_id = new.id and is_playing)) is not null then
        raise exception '%', public.wheel_pool_problem(new.pool_limit, new.roster_size, (select greatest(2, count(*))::int from public.league_members where league_id = new.id and is_playing)) using errcode = 'check_violation';
    end if;
    return new;
$e$);
select pg_temp.edit('public.live_draft_begin(bigint)', $e$    -- A slow draft starts by itself, so it goes on and the rule lets go where it has to.
$e$,
    $e$    if exists (select 1 from public.leagues where id = p_league and draft_wheel = 'gymnast' and wheel_ready_only and not coalesce(slow_draft, false)
                  and public.wheel_pool_problem(pool_limit, roster_size, cardinality(v_teams)) is not null) then
        raise exception '%', (select public.wheel_pool_problem(pool_limit, roster_size, cardinality(v_teams)) from public.leagues where id = p_league) using errcode = 'check_violation';
    end if;
    -- A slow draft starts by itself, so it goes on and the rule lets go where it has to.
$e$);
-- Everyone sees the setting on the Draft tab, in the draft and in spec mode, and changes go in the league's history.
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$        'theme_order', case when l.themes_spun$e$,
    $e$        'wheel_ready', coalesce(l.wheel_ready_only, false), 'theme_order', case when l.themes_spun$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$        'theme_order', case when l.themes_spun$e$,
    $e$        'wheel_ready', coalesce(l.wheel_ready_only, false), 'theme_order', case when l.themes_spun$e$);
select pg_temp.edit('public.log_league_rules()', $e$'draft_wheel', 'pool_limit'$e$,
    $e$'draft_wheel', 'wheel_ready_only', 'pool_limit'$e$);
notify pgrst, 'reload schema';
commit;
