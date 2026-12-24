-- In the last 2 days before a week locks, everyone in a league can see which teams have nobody up yet. Only yes or no:
-- who is in a lineup stays hidden until the lock. A team with even one gymnast up isn't listed.
-- Run this before the site update. Sites without the update never call it.
begin;
create function public.teams_without_lineup(p_league bigint) returns setof bigint
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    with week as (
        select w.season, w.week from (select public.current_season() as season, public.current_lineup_week() as week) w
         where public.app_now() < public.lineup_lock_at(w.season, w.week)
           and public.app_now() >= public.lineup_lock_at(w.season, w.week) - interval '2 days'
           -- A test date can't look ahead in a real league.
           and (now() >= public.lineup_lock_at(w.season, w.week) - interval '2 days' or public.is_admin() or public.is_qa_league(p_league))
           -- Not after the season: those weeks have no meets.
           and exists (select 1 from public.ncaa_meets n where n.season_year = w.season and n.week_number = w.week)
    )
    select m.id
      from week w
      join public.leagues l on l.id = p_league and coalesce(l.first_week, 1) <= w.week
      join public.league_members m on m.league_id = l.id and m.is_playing and not public.team_is_removed(m.id)
     where exists (select 1 from public.league_members me where me.league_id = p_league and me.user_id = auth.uid())
       and not (public.membership_mode() = 'on' and public.is_outsider(auth.uid()))
       and exists (select 1 from public.roster_gymnasts r where r.league_member_id = m.id)
       and not exists (select 1 from public.lineup_selections s where s.league_member_id = m.id and s.season_year = w.season and s.week_number = w.week)
$function$;
revoke all on function public.teams_without_lineup(bigint) from public, anon, authenticated;
grant execute on function public.teams_without_lineup(bigint) to authenticated;
commit;
