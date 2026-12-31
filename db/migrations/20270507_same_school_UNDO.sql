-- Takes back 20270507_same_school.sql. Put the site and the bot back first. School leagues spin for a school again, and trades that are waiting without a spin don't go through.
begin;
set local lock_timeout = '3s';
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', $a$'waiver_claims', 'school_spots', 'trade_spins',$a$, $b$'waiver_claims', 'trade_spins',$b$);
select pg_temp.edit('league_backups.tables()', $a$(29, 'school_spots', 'league_id = $1'),
           (3, 'league_aliases', 'league_id = $1')$a$, $b$(3, 'league_aliases', 'league_id = $1')$b$);
create or replace function public.trade_wheel_of(p_league bigint)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    -- In an alias league players pick aliases, and a spin would say who one is.
    -- With theme rounds a replacement has to fit the theme of her round. A spin on top of that could land on nobody who does.
    select case when l.alias_mode is not null or l.round_themes is not null then null
                when l.draft_style = 'previously_drafted' then l.trade_wheel else l.draft_wheel end
      from public.leagues l where l.id = p_league
$$;
drop trigger leagues_clear_school_spots on public.leagues;
drop trigger leagues_trim_school_spots on public.leagues;
drop function public.trim_school_spots();
drop trigger school_spots_joined on public.roster_gymnasts;
drop trigger school_spots_left on public.roster_gymnasts;
select pg_temp.edit('public.log_member_left()', 'if auth.uid() = old.user_id and (public.rosters_locked() or public.same_school_rule(old.league_id))', 'if auth.uid() = old.user_id and public.rosters_locked()');
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', '    perform set_config(''gymcord.any_school'', ''on'', true);
', '');
select pg_temp.edit('public.validate_waiver_claim()', 'if (v_league.round_themes is not null or public.same_school_rule(v_league.id)) and (tg_op', 'if v_league.round_themes is not null and (tg_op');
select pg_temp.edit('public.theme_plan_set(bigint, bigint[], bigint[])', '    if cardinality(p_adds) > 0 and public.same_school_rule((select league_id from public.league_members where id = p_member)) then
        if public.school_problem(p_member, p_adds, p_drops) is not null then raise exception ''%.'', public.school_problem(p_member, p_adds, p_drops) using errcode = ''check_violation''; end if;
        -- They come in one at a time. The first shouldn''t have to wait for the others, and whoever just went doesn''t count as left in the draft pool.
        perform set_config(''gymcord.school_adds'', (p_adds || p_drops)::text, true);
        return;
    end if;
', '');
select pg_temp.edit('public.theme_problem(bigint, bigint[], bigint[])', '    if cardinality(p_adds) > 0 and public.same_school_rule((select league_id from public.league_members where id = p_member)) then
        return public.school_problem(p_member, p_adds, p_drops);
    end if;
', '');
drop function public.leave_school_spot(), public.guard_same_school(), public.clear_school_spots(), public.school_problem(bigint, bigint[], bigint[]), public.school_left(bigint, bigint, bigint[], bigint[]), public.same_school_rule(bigint);
drop table public.school_spots;
notify pgrst, 'reload schema';
commit;
