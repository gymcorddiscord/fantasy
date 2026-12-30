-- Takes back 20270420_wheel_setup.sql. Put the site back first. Leagues keep the draft pool and wheel they have, and wheel_ready_only
-- stays as it is too: hosts can't change it any more, so for a league that wants it off, update that column by hand.
-- Run it while no live draft is running.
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

select pg_temp.edit('public.log_league_rules()', $e$'draft_wheel', 'wheel_ready_only', 'pool_limit'$e$,
    $e$'draft_wheel', 'pool_limit'$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$        'wheel_ready', coalesce(l.wheel_ready_only, false), 'theme_order', case when l.themes_spun$e$,
    $e$        'theme_order', case when l.themes_spun$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$        'wheel_ready', coalesce(l.wheel_ready_only, false), 'theme_order', case when l.themes_spun$e$,
    $e$        'theme_order', case when l.themes_spun$e$);
select pg_temp.edit('public.live_draft_begin(bigint)', $e$    if exists (select 1 from public.leagues where id = p_league and draft_wheel = 'gymnast' and wheel_ready_only and not coalesce(slow_draft, false)
                  and public.wheel_pool_problem(pool_limit, roster_size, cardinality(v_teams)) is not null) then
        raise exception '%', (select public.wheel_pool_problem(pool_limit, roster_size, cardinality(v_teams)) from public.leagues where id = p_league) using errcode = 'check_violation';
    end if;
    -- A slow draft starts by itself, so it goes on and the rule lets go where it has to.
$e$,
    $e$    -- A slow draft starts by itself, so it goes on and the rule lets go where it has to.
$e$);
select pg_temp.edit('public.guard_draft_wheel()', $e$    if new.draft_wheel = 'gymnast' and new.wheel_ready_only and (old.draft_wheel is distinct from 'gymnast' or old.wheel_ready_only is not true) and public.wheel_pool_problem(new.pool_limit, new.roster_size, (select greatest(2, count(*))::int from public.league_members where league_id = new.id and is_playing)) is not null then
        raise exception '%', public.wheel_pool_problem(new.pool_limit, new.roster_size, (select greatest(2, count(*))::int from public.league_members where league_id = new.id and is_playing)) using errcode = 'check_violation';
    end if;
    return new;
$e$,
    $e$    return new;
$e$);
select pg_temp.edit('public.guard_draft_wheel()', $e$if (new.draft_wheel, new.wheel_ready_only) is distinct from (old.draft_wheel, old.wheel_ready_only)
$e$,
    $e$if new.draft_wheel is distinct from old.draft_wheel
$e$);
select pg_temp.edit('public.guard_pool_limit()', $e$    if new.draft_wheel = 'gymnast' and new.wheel_ready_only and new.autodraft_completed_at is null then
        v_name := public.wheel_pool_problem(new.pool_limit, new.roster_size, v_teams);
        if v_name is not null then raise exception '%', v_name using errcode = 'check_violation'; end if;
    end if;
    return new;
end $function$$e$,
    $e$    return new;
end $function$$e$);
drop function public.wheel_settings(bigint, text, boolean), public.wheel_pool_problem(text, int, int);
create function public.wheel_settings(p_league bigint, p_wheel text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then raise exception 'The draft has already started' using errcode = 'check_violation'; end if;
    update public.leagues set draft_wheel = p_wheel where id = p_league;
    return public.live_draft_view(p_league, null, null);
end $$;
revoke all on function public.wheel_settings(bigint, text) from public, anon;
grant execute on function public.wheel_settings(bigint, text) to authenticated;
revoke insert (wheel_ready_only) on public.leagues from authenticated;
notify pgrst, 'reload schema';
commit;
