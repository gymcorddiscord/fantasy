-- Replace one or more weeks' lineups in a single step (Lineups: use last week,
-- copy to later weeks, clear this week). The page used to delete the old picks
-- and then add the new ones in separate requests, so a dropped connection in
-- between could leave a week empty. Here it all saves or nothing changes.
-- Runs as the signed-in player: the usual rules on lineup_selections (own team,
-- own roster, before the week locks, the per-event limit) still apply.
--
-- Undo: drop function public.replace_lineups(bigint, int, int[], jsonb);

create or replace function public.replace_lineups(p_member bigint, p_season int, p_weeks int[], p_picks jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare v_league bigint;
begin
    select league_id into v_league from public.league_members where id = p_member and user_id = auth.uid();
    if v_league is null then
        raise exception 'You can only change your own lineup' using errcode = '42501';
    end if;
    if exists (select 1 from unnest(p_weeks) w where w is null or w < 1 or public.app_now() >= public.lineup_lock_at(p_season, w)) then
        raise exception 'That week is locked' using errcode = '42501';
    end if;

    -- Two tabs saving at once take turns instead of mixing their picks.
    perform pg_advisory_xact_lock(hashtext('replace_lineups'), p_member::int);

    delete from public.lineup_selections
     where league_member_id = p_member and season_year = p_season and week_number = any (p_weeks);

    insert into public.lineup_selections (league_id, league_member_id, season_year, week_number, gymnast_id, event)
    select v_league, p_member, p_season, w.week, p.gymnast_id, p.event
      from (select distinct unnest(p_weeks) as week) w
     cross join (select distinct gymnast_id, event from jsonb_to_recordset(p_picks) as x(gymnast_id bigint, event text)) p;
end $$;

revoke all on function public.replace_lineups(bigint, int, int[], jsonb) from public, anon;
grant execute on function public.replace_lineups(bigint, int, int[], jsonb) to authenticated;
