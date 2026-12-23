-- Takes the host tools out again. Undo the site update first. Teams the host removed stay removed, and can still be brought back.
begin;
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if position(p_from in v) = 0 then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('public.log_member_left()', 'if current_setting(''gymcord.host_removal'', true) = ''on'' or not old.is_playing or', 'if not old.is_playing or');
select pg_temp.edit('public.guard_league_max_teams()', ' and not public.team_is_removed(id)', '');
select pg_temp.edit('public.discord_league_state(bigint)', ' and not public.team_is_removed(id)', '');
select pg_temp.edit('public.discord_league_state(bigint)', ' and not exists (select 1 from public.removed_teams r where r.league_member_id = m.id and r.restored_at is null and r.removed_by is not null)', '');
do $do$
declare v text := pg_get_functiondef('public.inactive_teams(bigint)'::regprocedure);
begin
    v := replace(replace(replace(v, ', by_host boolean)', ')'), ', t.removed_by is not null', ''), 'null::int, null::int, false', 'null::int, null::int');
    drop function public.inactive_teams(bigint);
    execute v;
end $do$;
revoke all on function public.inactive_teams(bigint) from public, anon, authenticated;
grant execute on function public.inactive_teams(bigint) to authenticated;
drop function public.host_remove_team(bigint), public.host_rename_team(bigint, text, boolean), public.hand_over_league(bigint),
    public.delete_league(bigint, text), public.swap_name(jsonb, text, text);
drop function public.league_for_host(bigint, text);
drop trigger ac_locked_name on public.league_members;
drop function public.guard_locked_team_name();
alter table public.league_members drop column name_locked;
alter table public.removed_teams drop column removed_by;
commit;
