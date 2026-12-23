-- League hosts can remove a team, rename a team, hand the league to another player, and delete the league.
-- Run this before the site update. Sites without the update keep working.
-- It edits the current versions of some functions by text, and stops without changing anything if one of them is different.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

-- Null means the site removed the team for missing 3 weeks. Set means the league host did it.
alter table public.removed_teams add column removed_by uuid;
-- The host picked this team's name, and the player can't change it. Null means no, so league copies from before this still restore.
alter table public.league_members add column name_locked boolean;

-- Only for the functions below: the league, locked, once it's clear this person may change it and no draft is running.
create function public.league_for_host(p_league bigint, p_doing text) returns public.leagues
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v public.leagues;
begin
    if p_league is null then
        raise exception 'That team is already gone' using errcode = 'check_violation';
    end if;
    select * into v from public.leagues where id = p_league for update;
    if v.id is null or not public.is_commissioner(p_league) then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    if exists (select 1 from public.live_drafts where league_id = p_league and phase = 'live') then
        raise exception 'The draft is running. You can % when it''s finished.', p_doing using errcode = 'check_violation';
    end if;
    return v;
end $function$;

-- Before the draft, or if the team never did anything, it's taken out of the league. After that it's emptied but keeps its
-- place and past scores, and the host can bring it back (restore_removed_team), the same as for inactive teams.
-- Either way the player can't join again until the host allows it.
create function public.host_remove_team(p_member bigint) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members;
    l public.leagues;
    v_ids bigint[];
    v_out boolean;
begin
    select * into m from public.league_members where id = p_member;
    l := public.league_for_host(m.league_id, 'remove a team');
    -- Again, now that the league is locked: the player may have just left.
    select * into m from public.league_members where id = p_member for update;
    if m.id is null or not m.is_playing then
        raise exception 'That team is already gone' using errcode = 'check_violation';
    elsif m.user_id = l.commissioner_id then
        raise exception 'The league host''s own team can''t be removed here. Leave the league from Team settings instead.' using errcode = 'check_violation';
    elsif public.team_is_removed(p_member) then
        raise exception 'That team was already removed' using errcode = 'check_violation';
    end if;
    select coalesce(array_agg(gymnast_id order by sort_order nulls last, id), '{}') into v_ids from public.roster_gymnasts where league_member_id = p_member;
    v_out := (l.draft_style <> 'previously_drafted' and l.autodraft_completed_at is null)
             or (v_ids = '{}' and not exists (select 1 from public.lineup_selections where league_member_id = p_member));

    if v_out then
        perform set_config('gymcord.host_removal', 'on', true);
        delete from public.league_members where id = p_member;
        perform set_config('gymcord.host_removal', '', true);
        insert into public.league_transactions (league_id, kind, actor_id, changes)
        values (l.id, 'left', auth.uid(), jsonb_build_array(jsonb_build_object('what', 'left', 'team', m.team_name, 'gymnasts', cardinality(v_ids), 'by_host', true)));
    else
        perform public.begin_roster_tx(l.id, 'drop', 'Team removed by the league host');
        delete from public.roster_gymnasts where league_member_id = p_member;
        update public.waiver_claims set status = 'cancelled', result_note = 'Team was removed' where league_member_id = p_member and status = 'pending';
        update public.trade_requests set status = 'cancelled', result_note = 'Team was removed', updated_at = now() where league_member_id = p_member and status = 'pending';
        perform public.end_roster_tx();
        delete from public.team_warnings where league_member_id = p_member;
    end if;
    insert into public.removed_teams (league_id, league_member_id, user_id, season_year, team_name, gymnast_ids, removed_by)
    values (l.id, case when v_out then null else p_member end, m.user_id, public.current_season(), m.team_name, v_ids, auth.uid());
    return jsonb_build_object('left', v_out, 'gymnasts', cardinality(v_ids));
end $function$;

-- A list of names with one of them changed. Anything else comes back as it was.
create function public.swap_name(p_names jsonb, p_old text, p_new text) returns jsonb
language sql immutable set search_path to 'public', 'pg_temp' as $function$
    select case when jsonb_typeof(p_names) = 'array'
                then (select coalesce(jsonb_agg(case when x = to_jsonb(p_old) then to_jsonb(p_new) else x end order by i), '[]') from jsonb_array_elements(p_names) with ordinality e(x, i))
                else p_names end
$function$;

-- The old name is also replaced in the league's History, since a bad name is the likely reason.
create function public.host_rename_team(p_member bigint, p_name text, p_lock boolean) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members;
    v_name text := btrim(p_name);
begin
    select * into m from public.league_members where id = p_member;
    perform public.league_for_host(m.league_id, 'rename a team');
    select * into m from public.league_members where id = p_member for update;
    if m.id is null or not m.is_playing then
        raise exception 'That team is already gone' using errcode = 'check_violation';
    elsif coalesce(length(v_name), 0) not between 1 and 30 then
        raise exception 'Team names are 1 to 30 characters' using errcode = 'check_violation';
    end if;
    update public.league_members set team_name = v_name, name_locked = coalesce(p_lock, false) where id = p_member;
    if v_name = m.team_name then return; end if;
    update public.league_transaction_items set team_name = v_name where league_member_id = p_member;
    update public.removed_teams set team_name = v_name where league_member_id = p_member;
    update public.league_transactions
       set changes = jsonb_build_array(jsonb_build_object('what', 'team_order', 'from', public.swap_name(changes -> 0 -> 'from', m.team_name, v_name),
                                                          'to', public.swap_name(changes -> 0 -> 'to', m.team_name, v_name)))
     where league_id = m.league_id and kind = 'rules' and changes -> 0 ->> 'what' = 'team_order';
    insert into public.league_transactions (league_id, kind, actor_id, changes)
    values (m.league_id, 'rules', auth.uid(), jsonb_build_array(jsonb_build_object('what', 'team_name', 'to', v_name)));
end $function$;

create function public.guard_locked_team_name() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if old.name_locked and auth.uid() = old.user_id and not public.is_commissioner(old.league_id) then
        raise exception 'Your league host set your team name. Ask them if you want to change it.' using errcode = 'check_violation';
    end if;
    return new;
end $function$;
create trigger ac_locked_name before update of team_name on public.league_members for each row
    when (new.team_name is distinct from old.team_name) execute function public.guard_locked_team_name();

-- The new host is someone with a team in the league. An old host with a team stays as a player. Without one, they leave the league.
create function public.hand_over_league(p_member bigint) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members;
    l public.leagues;
    v_name text;
    v_left int;
begin
    select * into m from public.league_members where id = p_member;
    l := public.league_for_host(m.league_id, 'hand over the league');
    select * into m from public.league_members where id = p_member for update;
    if m.id is null or not m.is_playing or public.team_is_removed(p_member) then
        raise exception 'The new host needs a team in this league' using errcode = 'check_violation';
    elsif m.user_id = l.commissioner_id then
        raise exception 'They already host this league' using errcode = 'check_violation';
    elsif public.is_outsider(m.user_id) then
        raise exception 'That player isn''t in the Gymcord Discord anymore, so they can''t host' using errcode = 'check_violation';
    elsif (select count(*) from public.leagues where commissioner_id = m.user_id) >= 50 then
        raise exception 'That player already hosts 50 leagues' using errcode = 'check_violation';
    end if;
    update public.leagues set commissioner_id = m.user_id where id = l.id;
    select display_name into v_name from public.profiles where id = m.user_id;
    insert into public.league_transactions (league_id, kind, actor_id, changes)
    values (l.id, 'rules', auth.uid(), jsonb_build_array(jsonb_build_object('what', 'host', 'to', coalesce(v_name, m.team_name), 'was', l.commissioner_id)));
    delete from public.league_members where league_id = l.id and user_id = l.commissioner_id and not is_playing;
    get diagnostics v_left = row_count;
    return jsonb_build_object('left', v_left > 0);
end $function$;

-- Deletes the league for everyone. A copy is kept first, so the database owner can bring it back: league_backups.restore(<id>).
-- The host types the league's name, checked here too. A Discord post has to come down first, because afterwards the bot can't find it.
create function public.delete_league(p_league bigint, p_name text) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare l public.leagues;
begin
    l := public.league_for_host(p_league, 'delete the league');
    if lower(btrim(coalesce(p_name, ''))) <> lower(btrim(l.name)) then
        raise exception 'That isn''t the league''s name' using errcode = 'check_violation';
    elsif exists (select 1 from public.league_discord where league_id = p_league and post_message_id is not null) then
        raise exception 'This league is still posted on Discord. Take the post down first.' using errcode = 'check_violation';
    end if;
    perform league_backups.take(p_league);
    -- Teams first: the roster rules allow a roster to go when its team is gone.
    delete from public.league_members where league_id = p_league;
    delete from public.leagues where id = p_league;
end $function$;

-- Replaces one piece of a function as it is now, and stops everything if that piece isn't there exactly once.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

-- History already says the host removed the team, so it doesn't also say the team left.
select pg_temp.edit('public.log_member_left()', 'if not old.is_playing or', 'if current_setting(''gymcord.host_removal'', true) = ''on'' or not old.is_playing or');
-- A removed team doesn't take up one of the league's spots.
select pg_temp.edit('public.guard_league_max_teams()', 'and is_playing and id is distinct from new.id)', 'and is_playing and id is distinct from new.id and not public.team_is_removed(id))');
select pg_temp.edit('public.discord_league_state(bigint)', 'where league_id = l.id and is_playing)', 'where league_id = l.id and is_playing and not public.team_is_removed(id))');
-- Someone the host removed loses the league's private Discord channel. An inactive player keeps it.
select pg_temp.edit('public.discord_league_state(bigint)', 'where m.league_id = l.id)',
    'where m.league_id = l.id and not exists (select 1 from public.removed_teams r where r.league_member_id = m.id and r.restored_at is null and r.removed_by is not null))');

-- The same list as before, plus who removed the team.
do $do$
declare v text := pg_get_functiondef('public.inactive_teams(bigint)'::regprocedure);
begin
    if position('gymnasts integer, still_free integer)' in v) = 0 or position('and r.gymnast_id = g))' in v) = 0 or position('null::int, null::int' || chr(10) in v) = 0 then
        raise exception 'inactive_teams has changed. Check it, then update this file.';
    end if;
    v := replace(v, 'gymnasts integer, still_free integer)', 'gymnasts integer, still_free integer, by_host boolean)');
    v := replace(v, 'and r.gymnast_id = g))', 'and r.gymnast_id = g)), t.removed_by is not null');
    v := replace(v, 'null::int, null::int' || chr(10), 'null::int, null::int, false' || chr(10));
    drop function public.inactive_teams(bigint);
    execute v;
end $do$;

revoke all on function public.inactive_teams(bigint), public.league_for_host(bigint, text), public.swap_name(jsonb, text, text), public.host_remove_team(bigint), public.host_rename_team(bigint, text, boolean),
    public.guard_locked_team_name(), public.hand_over_league(bigint), public.delete_league(bigint, text) from public, anon, authenticated;
grant execute on function public.inactive_teams(bigint), public.host_remove_team(bigint), public.host_rename_team(bigint, text, boolean),
    public.hand_over_league(bigint), public.delete_league(bigint, text) to authenticated;
commit;
