-- leagues.wheel_ready_only: a wheelie draft that leaves out injured gymnasts (short and long term) and anyone who was on a
-- roster last season but has no scores from it. Freshmen weren't on one yet, so they stay in. Null and false are the same:
-- only anyone out for the season is left out, as before. No league has it on until something turns it on.
--
--   * It's looked up at every spin and every pick, so someone who gets hurt during a slow draft is off from the next spin,
--     and someone who recovers, or whose missing scores are added, is back on. Nobody leaves a team over it.
--   * They only come back on when nobody else is left, so a draft can't get stuck.
--
-- Scores are the averages on gymnasts, the same ones the site and the "events:" draft pools go by.
-- Drafts without a wheel don't change. Run it while no live draft is running. Undo: 20270415_wheel_ready_only_UNDO.sql.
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

alter table public.leagues add column wheel_ready_only boolean;
grant select (wheel_ready_only) on public.leagues to anon, authenticated;

create function public.wheel_sits_out(g public.gymnasts) returns boolean language sql stable set search_path to 'public', 'pg_temp' as $$
    select coalesce(g.injury_status, 'healthy') <> 'healthy'
        or (regexp_replace(upper(coalesce(g.class_year, '')), '^R-', '') <> 'FR' and num_nonnulls(g.vault_avg, g.bars_avg, g.beam_avg, g.floor_avg) = 0)
$$;

revoke all on function public.wheel_sits_out(public.gymnasts) from public, anon, authenticated;

-- The wheel itself: the last column says who sits out. It kept its name from when that was only long injuries.
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', $e$select pool_limit from public.leagues where leagues.id = p_league$e$,
    $e$select pool_limit, coalesce(wheel_ready_only, false) as ready_only from public.leagues where leagues.id = p_league$e$);
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', $e$g.injury_status = 'long_term'$e$,
    $e$g.injury_status = 'long_term' or (l.ready_only and public.wheel_sits_out(g))$e$);
-- A turn's spin stays, unless everyone left at that school sits out and other schools still have someone.
select pg_temp.edit('public.live_draft_draw(bigint, boolean)', $e$g.school = s.ncaa_team_id else g.id = s.gymnast_id end) then$e$,
    $e$g.school = s.ncaa_team_id and (not g.out_long or (select wheel_ready_only from public.leagues where id = p_league) is not true or not exists (select 1 from public.wheel_gymnasts(p_league, v_team) y where not y.out_long)) else g.id = s.gymnast_id end) then$e$);
-- A school wheel: the school can have both, and only the others can be picked.
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $e$    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$e$,
    $e$    if d.wheel = 'school' and (select wheel_ready_only from public.leagues where id = p_league) and (select bool_or(w.out_long and w.id = p_gymnast) and bool_or(not w.out_long)
                                  from public.live_draft_spins s join public.wheel_gymnasts(p_league, v_team) w on w.school = s.ncaa_team_id
                                 where s.league_id = p_league and s.n = d.n) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = p_gymnast;
        raise exception '% is injured or has no scores from last season, so she sits out this draft. Pick someone else.', v_name using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$e$);
-- The site's own picks, from the draft list and without one.
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$    v_spin public.live_draft_spins;
begin$e$,
    $e$    v_spin public.live_draft_spins;
    v_ready bigint[];   -- on a school wheel with wheel_ready_only: who this team can have
begin$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$        v_spin := public.live_draft_draw(p_league, true);
$e$,
    $e$        v_spin := public.live_draft_draw(p_league, true);
        if v_spin.gymnast_id is null and (select wheel_ready_only from public.leagues where id = p_league) then
            with w as materialized (select * from public.wheel_gymnasts(p_league, v_team) x where x.school = v_spin.ncaa_team_id)
            select array_agg(w.id) into v_ready from w where not w.out_long or not exists (select 1 from w y where not y.out_long);
        end if;
$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$and coalesce(e.gymnast_id = any (v_open), true)$e$,
    $e$and coalesce(e.gymnast_id = any (v_open), true) and coalesce(e.gymnast_id = any (v_ready), true)$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$and coalesce(g.id = any (v_open), true)$e$,
    $e$and coalesce(g.id = any (v_open), true) and coalesce(g.id = any (v_ready), true)$e$);
notify pgrst, 'reload schema';
commit;
