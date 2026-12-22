-- Which schools' scores have loaded, by meet date and event. Lineups uses it to tell "didn't compete" from "not in yet".
-- Read-only. Follows the same rules as the other score views (hidden before the meet date, samples on the test site only).
create or replace view public.team_scores_in with (security_invoker = true) as
select distinct g.ncaa_team_id, s.season_year, s.week_number, s.meet_date, s.event
  from public.gymnast_event_scores_all s
  join public.gymnasts g on g.id = s.gymnast_id
 where s.event <> 'aa';
revoke all on public.team_scores_in from public, anon, authenticated;
grant select on public.team_scores_in to anon, authenticated;
notify pgrst, 'reload schema';
