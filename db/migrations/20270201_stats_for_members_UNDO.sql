begin;
set local lock_timeout = '3s';
do $$
declare t text;
begin
    foreach t in array array['gymnasts', 'scores', 'gymnast_club_highs', 'gymnast_club_seasons', 'gymnast_meet_schedule_legacy'] loop
        continue when to_regclass('public.' || t) is null;
        execute format('drop policy "Only signed-in members can read" on public.%I', t);
    end loop;
end $$;
do $$
declare v text := pg_get_viewdef('public.gymnast_event_week_scores'::regclass); n text;
begin
    n := regexp_replace(v, ' AND \(\(CURRENT_USER .*may_read_leagues[^\n]*\n', E')\n');
    if n = v or n like '%may_read_leagues%' then raise exception 'gymnast_event_week_scores has changed. Check it, then update this file.'; end if;
    execute 'create or replace view public.gymnast_event_week_scores as ' || n;
end $$;
notify pgrst, 'reload schema';
commit;
