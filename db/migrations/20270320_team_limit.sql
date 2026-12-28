-- The host sets how many teams fit in the league, in League settings. Until now only the Discord post could.
--   * set_team_limit(): host only, 2 to 50, and never fewer than the teams already in.
--   * League history says when it changes.
begin;
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

create function public.set_team_limit(p_league bigint, p_teams int) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    -- Locks the league, so nobody takes the last spot in between.
    l public.leagues := public.league_for_host(p_league, 'change how many teams can join');
    v_teams int;
    v_side int;
begin
    if p_teams is null or p_teams not between 2 and 50 then
        raise exception 'Pick between 2 and 50 teams' using errcode = 'check_violation';
    end if;
    select count(*) into v_teams from public.playing_teams(p_league);
    if p_teams < v_teams then
        raise exception 'This league already has % teams', v_teams using errcode = 'check_violation';
    end if;
    if l.format = 'versus' then
        select max(n) into v_side from (select count(*) as n from public.playing_teams(p_league) where group_no is not null group by group_no) x;
        if p_teams < v_side * 2 then
            raise exception 'One side already has % teams, so the limit has to be at least %', v_side, v_side * 2 using errcode = 'check_violation';
        end if;
    end if;
    -- leagues_format refuses an odd number for Versus and Duel.
    update public.leagues set max_teams = p_teams, settings_updated_at = now() where id = p_league and max_teams is distinct from p_teams;
end $function$;
revoke all on function public.set_team_limit(bigint, int) from public, anon;
grant execute on function public.set_team_limit(bigint, int) to authenticated;

select pg_temp.edit('public.log_league_rules()', 'array[''name'', ''roster_size'',', 'array[''name'', ''max_teams'', ''roster_size'',');
commit;
