-- Takes back 20270419_wheel_pick_anyone.sql: with leagues.wheel_ready_only, they can't be picked while others are left at that school.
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

select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $e$    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then
$e$,
    $e$    if d.wheel = 'school' and (select wheel_ready_only from public.leagues where id = p_league) and (select bool_or(w.out_long and w.id = p_gymnast) and bool_or(not w.out_long)
                                  from public.live_draft_spins s join public.wheel_gymnasts(p_league, v_team) w on w.school = s.ncaa_team_id
                                 where s.league_id = p_league and s.n = d.n) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = p_gymnast;
        raise exception '% is injured or has no scores from last season, so she sits out this draft. Pick someone else.', v_name using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then
$e$);
commit;
