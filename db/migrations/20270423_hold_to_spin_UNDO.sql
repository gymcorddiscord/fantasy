-- Takes back 20270423_hold_to_spin.sql. Put the site back first. Spins that were made stay as they are. A wheel someone is holding right now
-- is let go of, and they spin again without holding. Run it while no live draft is running.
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

select pg_temp.edit('league_backups.tables()', $e$(22, 'live_draft_spins', 'league_id = $1'),
           (27, 'live_draft_holds', 'league_id = $1')$e$, $e$(22, 'live_draft_spins', 'league_id = $1')$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$        'theme_spin', case when l.themes_spun and cardinality(d.theme_order) > 0 then d.theme_spin end,
        'theme_ago', case when l.themes_spun$e$, $e$        'theme_ago', case when l.themes_spun$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$        'theme_spin', case when l.themes_spun and cardinality(d.theme_order) > 0 then d.theme_spin end,
        'theme_ago', case when l.themes_spun$e$, $e$        'theme_ago', case when l.themes_spun$e$);
select pg_temp.edit('public.live_draft_autopick(bigint)', 'turn_ends_at = turn_ends_at + interval ''7 seconds'', auto_at = auto_at + interval ''7 seconds''', 'turn_ends_at = turn_ends_at + interval ''6 seconds'', auto_at = auto_at + interval ''6 seconds''');
select pg_temp.edit('public.live_draft_begin(bigint)', '    delete from public.live_draft_spins where league_id = p_league;
    delete from public.live_draft_holds where league_id = p_league;
', '    delete from public.live_draft_spins where league_id = p_league;
');
drop function public.live_draft_hold(bigint, int, boolean), public.live_draft_spin(bigint, int, int, int, int), public.live_draft_spin_theme(bigint, int, int, int, int),
    public.live_draft_draw(bigint, boolean, int), public.live_draft_draw_theme(bigint, int), public.live_draft_spin_time(bigint, timestamptz), public.live_draft_spinner(bigint, int, boolean),
    public.wheel_let_go(bigint, int, boolean, bigint[], int), public.themes_left(bigint), public.wheel_ring(bigint[]), public.live_draft_spin_stands(bigint, bigint, int),
    public.wheel_choices(bigint, bigint, text), public.wheel_held(int), public.wheel_luck(int);
drop table public.live_draft_holds;
alter table public.live_draft_spins drop column ring, drop column hold, drop column luck;
alter table public.live_drafts drop column theme_spin;

-- As they were before it.
CREATE OR REPLACE FUNCTION public.live_draft_draw(p_league bigint, p_by_site boolean)
 RETURNS live_draft_spins
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    d public.live_drafts;
    s public.live_draft_spins;
    v_team bigint;
begin
    select * into d from public.live_drafts where league_id = p_league;
    d.wheel := public.live_draft_wheel(d, d.n);
    v_team := public.live_draft_team(d, d.n);
    if d.wheel is null or d.phase <> 'live' or v_team is null then return null; end if;
    select * into s from public.live_draft_spins where league_id = p_league and n = d.n;
    -- After an undo the spin stays, unless that school has nobody left by now.
    if found and exists (select 1 from public.wheel_gymnasts(p_league, v_team) g
                          where case when s.gymnast_id is null then g.school = s.ncaa_team_id and (not g.out_long or (select wheel_ready_only from public.leagues where id = p_league) is not true or not exists (select 1 from public.wheel_gymnasts(p_league, v_team) y where not y.out_long)) else g.id = s.gymnast_id end) then
        return s;
    end if;
    delete from public.live_draft_spins where league_id = p_league and n = d.n;

    s := null;
    s.league_id := p_league;
    s.n := d.n;
    s.league_member_id := (select id from public.league_members where id = v_team);
    s.by_site := p_by_site;
    s.spun_at := clock_timestamp();
    -- gen_random_uuid() comes from the system's secure random numbers, so nobody can work out the next spin.
    -- Someone out for the season is only on the wheel when nobody else is.
    if d.wheel = 'school' then
        with w as materialized (select * from public.wheel_gymnasts(p_league, v_team)),
             x as (select distinct w.school from w where not w.out_long or not exists (select 1 from w y where not y.out_long))
        select array_agg(x.school order by t.short_name) into s.options from x join public.ncaa_teams t on t.id = x.school;
        s.options := coalesce(s.options, '{}');
        s.choices := cardinality(s.options);
        select o into s.ncaa_team_id from unnest(s.options) o order by gen_random_uuid() limit 1;
    else
        s.options := '{}';
        with w as materialized (select * from public.wheel_gymnasts(p_league, v_team))
        select w.id, w.school, count(*) over () into s.gymnast_id, s.ncaa_team_id, s.choices from w
         where not w.out_long or not exists (select 1 from w y where not y.out_long) order by gen_random_uuid() limit 1;
    end if;
    if s.ncaa_team_id is null then return null; end if;
    insert into public.live_draft_spins select s.*;
    return s;
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_spin(p_league bigint, p_n integer, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    d public.live_drafts;
    s public.live_draft_spins;
    v_team bigint;
    v_new boolean;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    if public.round_unspun(p_league) then raise exception 'Spin for this round''s theme first' using errcode = 'check_violation'; end if;
    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel is null then raise exception 'This draft doesn''t have a wheel' using errcode = 'check_violation'; end if;
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    v_team := public.live_draft_team(d, d.n);
    if not exists (select 1 from public.league_members where id = v_team and user_id = auth.uid()) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null then raise exception 'The draft is paused' using errcode = 'check_violation'; end if;
    v_new := not exists (select 1 from public.live_draft_spins where league_id = p_league and n = d.n);
    s := public.live_draft_draw(p_league, false);
    if s.league_id is null then raise exception 'There''s nobody left on the wheel' using errcode = 'check_violation'; end if;
    if s.gymnast_id is not null then
        perform public.live_draft_apply(p_league, s.gymnast_id, false, false);
        update public.live_draft_seats set missed = 0 where league_member_id = v_team;
    end if;
    -- Watching the wheel doesn't cost anyone time: yours for a school, the next player's for a gymnast.
    if v_new then
        update public.live_drafts set turn_ends_at = turn_ends_at + interval '6 seconds', auto_at = auto_at + interval '6 seconds' where league_id = p_league;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_draw_theme(p_league bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_row int;
begin
    if not public.round_unspun(p_league) then return false; end if;
    select i - 1 into v_row from public.leagues l, public.live_drafts d, jsonb_array_elements(l.round_themes) with ordinality e(x, i)
     where l.id = p_league and d.league_id = p_league and (i - 1)::int <> all (d.theme_order) order by gen_random_uuid() limit 1;
    update public.live_drafts set theme_order = theme_order || v_row, theme_at = clock_timestamp() where league_id = p_league;
    return true;
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_spin_theme(p_league bigint, p_n integer, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    -- The league host can do it for someone who's away, like picking for them.
    if not exists (select 1 from public.league_members where id = public.live_draft_team(d, d.n) and user_id = auth.uid()) and not public.is_commissioner(p_league) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null then raise exception 'The draft is paused' using errcode = 'check_violation'; end if;
    -- Watching the wheel doesn't cost anyone time.
    if public.live_draft_draw_theme(p_league) then
        update public.live_drafts set turn_ends_at = turn_ends_at + interval '6 seconds', auto_at = auto_at + interval '6 seconds' where league_id = p_league;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_spin_view(p_league bigint, p_n integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    select jsonb_build_object('n', s.n, 'team', s.league_member_id, 'school', s.ncaa_team_id, 'gymnast', s.gymnast_id, 'options', to_jsonb(s.options),
                              'choices', s.choices, 'ago', greatest(0, floor(extract(epoch from clock_timestamp() - s.spun_at) * 1000)))
      from public.live_draft_spins s where s.league_id = p_league and s.n <= p_n order by s.n desc limit 1
$function$;

revoke all on function public.live_draft_draw(bigint, boolean), public.live_draft_draw_theme(bigint), public.live_draft_spin(bigint, int, int, int),
    public.live_draft_spin_theme(bigint, int, int, int), public.live_draft_spin_view(bigint, int) from public, anon, authenticated;
grant execute on function public.live_draft_spin(bigint, int, int, int), public.live_draft_spin_theme(bigint, int, int, int) to authenticated;
notify pgrst, 'reload schema';
commit;
