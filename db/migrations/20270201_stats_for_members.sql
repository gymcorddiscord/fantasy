-- Gymnasts and their scores are only for signed-in members of the Gymcord Discord, like leagues (20270125_players_only_reads.sql).
-- Schools and the meet schedule stay readable by anyone. Jobs, waivers and the Discord bot still read everything.
-- Put the site on main AND beta first: both use this database, and an older version shows an empty stats page to people who aren't logged in.
-- To undo both, run this file's UNDO before 20270125's.
begin;
set local lock_timeout = '3s';

do $$
declare t text;
begin
    foreach t in array array['gymnasts', 'scores', 'gymnast_club_highs', 'gymnast_club_seasons', 'gymnast_meet_schedule_legacy'] loop
        continue when to_regclass('public.' || t) is null; -- the last one isn't in the test copy
        -- In a subquery so it's worked out once per request, not once per row.
        execute format('create policy "Only signed-in members can read" on public.%I as restrictive for select to anon, authenticated using ((select public.may_read_leagues()))', t);
    end loop;
end $$;

-- This view skips the rules on the tables, so it asks too. Only browsers are asked: waivers and standings read it with nobody signed in.
do $do$
declare
    v text := rtrim(pg_get_viewdef('public.gymnast_event_week_scores'::regclass), E'; \n');
    a text := E'\n  GROUP BY ';
begin
    if length(v) - length(replace(v, a, '')) <> length(a) or v !~ '\n  WHERE \(\(.*\n  GROUP BY ' or v like '%may_read_leagues%' then
        raise exception 'gymnast_event_week_scores has changed. Check it, then update this file.';
    end if;
    execute 'create or replace view public.gymnast_event_week_scores as '
        || replace(v, a, $w$ AND (current_user not in ('anon', 'authenticated') or (select public.may_read_leagues()))$w$ || a);
end $do$;

notify pgrst, 'reload schema';
commit;
