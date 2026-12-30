-- Takes back 20270415_wheel_ready_only.sql. Put the site back first. Wheels then only leave out anyone out for the season.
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

select pg_temp.edit('public.live_draft_autopick(bigint)', $e$and coalesce(g.id = any (v_open), true) and coalesce(g.id = any (v_ready), true)$e$,
    $e$and coalesce(g.id = any (v_open), true)$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$and coalesce(e.gymnast_id = any (v_open), true) and coalesce(e.gymnast_id = any (v_ready), true)$e$,
    $e$and coalesce(e.gymnast_id = any (v_open), true)$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$        v_spin := public.live_draft_draw(p_league, true);
        if v_spin.gymnast_id is null and (select wheel_ready_only from public.leagues where id = p_league) then
            with w as materialized (select * from public.wheel_gymnasts(p_league, v_team) x where x.school = v_spin.ncaa_team_id)
            select array_agg(w.id) into v_ready from w where not w.out_long or not exists (select 1 from w y where not y.out_long);
        end if;
$e$,
    $e$        v_spin := public.live_draft_draw(p_league, true);
$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $e$    v_spin public.live_draft_spins;
    v_ready bigint[];   -- on a school wheel with wheel_ready_only: who this team can have
begin$e$,
    $e$    v_spin public.live_draft_spins;
begin$e$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $e$    if d.wheel = 'school' and (select wheel_ready_only from public.leagues where id = p_league) and (select bool_or(w.out_long and w.id = p_gymnast) and bool_or(not w.out_long)
                                  from public.live_draft_spins s join public.wheel_gymnasts(p_league, v_team) w on w.school = s.ncaa_team_id
                                 where s.league_id = p_league and s.n = d.n) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = p_gymnast;
        raise exception '% is injured or has no scores from last season, so she sits out this draft. Pick someone else.', v_name using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$e$,
    $e$    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$e$);
select pg_temp.edit('public.live_draft_draw(bigint, boolean)', $e$g.school = s.ncaa_team_id and (not g.out_long or (select wheel_ready_only from public.leagues where id = p_league) is not true or not exists (select 1 from public.wheel_gymnasts(p_league, v_team) y where not y.out_long)) else g.id = s.gymnast_id end) then$e$,
    $e$g.school = s.ncaa_team_id else g.id = s.gymnast_id end) then$e$);
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', $e$g.injury_status = 'long_term' or (l.ready_only and public.wheel_sits_out(g))$e$,
    $e$g.injury_status = 'long_term'$e$);
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', $e$select pool_limit, coalesce(wheel_ready_only, false) as ready_only from public.leagues where leagues.id = p_league$e$,
    $e$select pool_limit from public.leagues where leagues.id = p_league$e$);
drop function public.wheel_sits_out(public.gymnasts);
alter table public.leagues drop column wheel_ready_only;
notify pgrst, 'reload schema';
commit;
