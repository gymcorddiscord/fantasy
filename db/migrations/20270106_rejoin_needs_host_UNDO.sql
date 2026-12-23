-- Takes 20270106_rejoin_needs_host.sql out again. Anyone who quit while it was on stays on the host's list until the host lets them rejoin.
begin;
create or replace function pg_temp.cut(p_fn regprocedure, p_start text, p_end text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn); a int := position(p_start in v); b int;
begin
    b := position(p_end in substr(v, a + length(p_start)));
    if a = 0 or b = 0 then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute left(v, a - 1) || substr(v, a + length(p_start) + b - 1);
end $$;
select pg_temp.cut('public.log_member_left()', '    -- Only when players leave by themselves', E'    return old;\nend');
select pg_temp.cut('public.guard_removed_team()', '        if exists (select 1 from public.removed_teams where league_id = new.league_id and user_id = new.user_id and restored_at is null and league_member_id is null', '        if exists (select 1 from public.removed_teams where league_id = new.league_id and user_id = new.user_id and restored_at is null)');
commit;
