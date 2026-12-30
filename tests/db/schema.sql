-- The database as it was on Dec 22 2026: tables, rules and permissions, no data.
-- Tables that only feed scores and injuries in are left out. Newer files in db/migrations are
-- applied on top (see lib/stack.mjs), so there is no need to edit this for a normal change.
CREATE FUNCTION public.admin_delete_meet(p_meet bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    delete from public.ncaa_meet_teams where meet_id = p_meet;
    delete from public.ncaa_meets where id = p_meet;
end $$;
CREATE FUNCTION public.admin_save_meet(p_meet jsonb) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id bigint := nullif(p_meet->>'id', '')::bigint; t bigint;
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    if jsonb_array_length(coalesce(p_meet->'team_ids', '[]'::jsonb)) < 1 then
        raise exception 'A meet needs at least one school' using errcode = 'check_violation';
    end if;
    if v_id is null then
        insert into public.ncaa_meets (id, season_year, meet_date, meet_time, name, venue, host_team_id, external_id)
        values ((select coalesce(max(id), 0) + 1 from public.ncaa_meets),
                coalesce((p_meet->>'season_year')::int, public.season_year_for_meet_date((p_meet->>'meet_date')::date)),
                (p_meet->>'meet_date')::date, nullif(p_meet->>'meet_time', ''),
                nullif(p_meet->>'name', ''), nullif(p_meet->>'venue', ''), nullif(p_meet->>'host_team_id', '')::bigint, 'admin')
        returning id into v_id;
    else
        update public.ncaa_meets set meet_date = (p_meet->>'meet_date')::date,
            meet_time = nullif(p_meet->>'meet_time', ''),
            name = nullif(p_meet->>'name', ''),
            venue = nullif(p_meet->>'venue', ''),
            host_team_id = nullif(p_meet->>'host_team_id', '')::bigint,
            updated_at = now()
         where id = v_id;
        delete from public.ncaa_meet_teams where meet_id = v_id;
    end if;
    for t in select (x)::bigint from jsonb_array_elements_text(p_meet->'team_ids') x loop
        insert into public.ncaa_meet_teams (meet_id, ncaa_team_id) values (v_id, t) on conflict do nothing;
    end loop;
    return v_id;
end $$;
CREATE FUNCTION public.admin_set_injury(p_gymnast bigint, p_status text, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    if p_status not in ('healthy', 'short_term', 'long_term') then
        raise exception 'Unknown injury status' using errcode = 'check_violation';
    end if;
    update public.gymnasts set injury_status = p_status,
        injury_note = case when p_status = 'healthy' then null else nullif(trim(p_note), '') end
     where id = p_gymnast;
end $$;
CREATE FUNCTION public.app_now() RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select now() + case
        when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test'
        then coalesce((select t.offset_interval from public.qa_time_travel t
                       where t.user_id = auth.uid() and public.can_time_travel(t.user_id)), interval '0')
        else interval '0'
    end
$$;
CREATE FUNCTION public.begin_roster_tx(p_league bigint, p_kind text, p_note text, p_run bigint DEFAULT NULL::bigint) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_tx bigint;
begin
    insert into public.league_transactions (league_id, kind, actor_id, note, waiver_run_id)
    values (p_league, p_kind, auth.uid(), p_note, p_run) returning id into v_tx;
    perform set_config('gymcord.tx_id', v_tx::text, true);
    perform set_config('gymcord.privileged', 'on', true);
    return v_tx;
end $$;
CREATE FUNCTION public.can_time_travel(p_user uuid DEFAULT auth.uid()) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ select p_user is not null $$;
CREATE FUNCTION public.cancel_trade_request(p_id bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare r public.trade_requests;
begin
    select * into r from public.trade_requests where id = p_id for update;
    if r.id is null or not exists (select 1 from public.league_members where id = r.league_member_id and user_id = auth.uid()) then
        raise exception 'Only the team that sent this request can withdraw it' using errcode = '42501';
    end if;
    if r.status <> 'pending' then
        return r.status;
    end if;
    update public.trade_requests set status = 'cancelled', updated_at = now() where id = p_id;
    return 'cancelled';
end $$;
CREATE FUNCTION public.cleanup_lineups_on_roster_delete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    delete from public.lineup_selections
     where league_member_id = old.league_member_id and gymnast_id = old.gymnast_id
       and public.app_now() < public.lineup_lock_at(season_year, week_number);
    return old;
end $$;
CREATE FUNCTION public.commissioner_roster_move(p_league bigint, p_moves jsonb, p_note text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_league public.leagues;
    v_tx bigint;
    m jsonb;
    v_g bigint; v_from bigint; v_to bigint;
    v_bad text;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can make roster moves' using errcode = '42501';
    end if;
    if coalesce(length(trim(p_note)), 0) < 3 then
        raise exception 'Add a short note explaining the move' using errcode = 'check_violation';
    end if;
    if jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) = 0 then
        raise exception 'Pick at least one gymnast to move' using errcode = 'check_violation';
    end if;
    if exists (select 1 from jsonb_array_elements(p_moves) x
                where nullif(x->>'from_member_id', '') is not null and nullif(x->>'to_member_id', '') is not null) then
        raise exception 'Gymnasts can only move between a team and the draft pool' using errcode = 'check_violation';
    end if;
    select * into v_league from public.leagues where id = p_league for update;
    if (select count(distinct (x->>'gymnast_id')) from jsonb_array_elements(p_moves) x) <> jsonb_array_length(p_moves) then
        raise exception 'A gymnast appears twice in this move' using errcode = 'check_violation';
    end if;
    v_tx := public.begin_roster_tx(p_league, 'commissioner', trim(p_note));
    for m in select * from jsonb_array_elements(p_moves) loop
        v_g := (m->>'gymnast_id')::bigint;
        v_from := nullif(m->>'from_member_id', '')::bigint;
        v_to := nullif(m->>'to_member_id', '')::bigint;
        if v_from is not distinct from v_to then
            raise exception 'Each gymnast has to move somewhere new' using errcode = 'check_violation';
        end if;
        if v_from is not null then
            if not exists (select 1 from public.roster_gymnasts where league_id = p_league and league_member_id = v_from and gymnast_id = v_g) then
                select first_name || ' ' || last_name into v_bad from public.gymnasts where id = v_g;
                raise exception '% is no longer on that team', coalesce(v_bad, 'That gymnast') using errcode = 'check_violation';
            end if;
            delete from public.roster_gymnasts where league_member_id = v_from and gymnast_id = v_g;
        elsif exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = v_g) then
            select first_name || ' ' || last_name into v_bad from public.gymnasts where id = v_g;
            raise exception '% is already on a team in this league', coalesce(v_bad, 'That gymnast') using errcode = 'check_violation';
        end if;
        if v_to is not null and not exists (select 1 from public.league_members where id = v_to and league_id = p_league) then
            raise exception 'That team is not in this league' using errcode = 'check_violation';
        end if;
    end loop;
    for m in select * from jsonb_array_elements(p_moves) loop
        v_to := nullif(m->>'to_member_id', '')::bigint;
        if v_to is not null then
            insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id)
            values (p_league, v_to, (m->>'gymnast_id')::bigint);
        end if;
    end loop;
    perform public.end_roster_tx();
    return v_tx;
end $$;
CREATE FUNCTION public.current_lineup_week(p_season integer DEFAULT NULL::integer) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select case when public.app_now() < public.lineup_lock_at(coalesce(p_season, public.current_season()), 1) then 1
                else floor(extract(epoch from (public.app_now() - public.lineup_lock_at(coalesce(p_season, public.current_season()), 1))) / (7 * 86400))::int + 2 end
$$;
CREATE FUNCTION public.current_season() RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select case when extract(month from (public.app_now() at time zone 'America/New_York')) >= 7
                then extract(year from (public.app_now() at time zone 'America/New_York'))::int + 1
                else extract(year from (public.app_now() at time zone 'America/New_York'))::int end
$$;
CREATE FUNCTION public.discord_begin_post(p_league bigint, p_user uuid, p_test boolean, p_pitch text, p_time text, p_beginners boolean, p_max_teams integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
    v_league public.leagues;
    v_row public.league_discord;
    v_teams int;
begin
    select * into v_league from public.leagues where id = p_league for no key update;
    if not found or v_league.commissioner_id is distinct from p_user then
        raise exception 'Only the league host can post this league' using errcode = 'check_violation';
    end if;
    if v_league.draft_style not in ('autodraft', 'live') then
        raise exception 'Only autodraft and live draft leagues can be posted here' using errcode = 'check_violation';
    end if;
    if v_league.autodraft_completed_at is not null or v_league.autodraft_start_at is null or v_league.autodraft_start_at <= now() then
        raise exception 'This league has already drafted' using errcode = 'check_violation';
    end if;
    if length(btrim(coalesce(p_pitch, ''))) not between 1 and 500 then
        raise exception 'Write a pitch of up to 500 characters' using errcode = 'check_violation';
    end if;
    select count(*) into v_teams from public.league_members where league_id = p_league and is_playing;
    if p_max_teams is null or p_max_teams not between 2 and 50 then
        raise exception 'Pick between 2 and 50 teams' using errcode = 'check_violation';
    elsif p_max_teams <= v_teams then
        raise exception 'This league already has % teams. Raise the total to open more spots.', v_teams using errcode = 'check_violation';
    end if;
    select * into v_row from public.league_discord where league_id = p_league for update;
    if v_row.busy_since > now() - interval '1 minute' then
        raise exception 'Still working on the last change. Try again in a minute.' using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where host_id = p_user and test = p_test and at > now() - interval '1 day') >= 3 then
        raise exception 'You can post 3 times a day. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    update public.leagues set max_teams = p_max_teams where id = p_league and max_teams is distinct from p_max_teams;
    insert into public.league_discord as d (league_id, test, pitch, time_commitment, beginners, busy_since)
    values (p_league, p_test, btrim(p_pitch), p_time, coalesce(p_beginners, false), now())
    on conflict (league_id) do update set
        test = case when d.post_message_id is null then excluded.test else d.test end,
        pitch = excluded.pitch, time_commitment = excluded.time_commitment, beginners = excluded.beginners, busy_since = now();
    return public.discord_league_state(p_league);
end
$$;
CREATE FUNCTION public.discord_begin_sync(p_league bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    update public.league_discord set busy_since = now()
     where league_id = p_league and (busy_since is null or busy_since <= now() - interval '1 minute')
       and (channel_id is not null or post_message_id is not null);
    if not found then return null; end if;
    return public.discord_league_state(p_league);
end
$$;
CREATE FUNCTION public.discord_league_state(p_league bigint) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select jsonb_build_object(
        'league', to_jsonb(l) || jsonb_build_object('max_teams', coalesce(l.max_teams, 50)),
        'host_name', (select display_name from public.profiles where id = l.commissioner_id),
        'host_discord_id', (select provider_id from auth.identities where user_id = l.commissioner_id and provider = 'discord' limit 1),
        'seconds', coalesce((select seconds from public.live_drafts where league_id = l.id), 60),
        'teams', (select count(*) from public.league_members where league_id = l.id and is_playing),
        'people', coalesce((select jsonb_agg(distinct i.provider_id) from public.league_members m
                              join auth.identities i on i.user_id = m.user_id and i.provider = 'discord'
                             where m.league_id = l.id), '[]'),
        'draft_over', l.autodraft_completed_at is not null or l.autodraft_start_at is null or l.autodraft_start_at <= now(),
        'discord', (select to_jsonb(d) from public.league_discord d where d.league_id = l.id))
      from public.leagues l where l.id = p_league
$$;
CREATE FUNCTION public.discord_overdue() RETURNS SETOF bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select d.league_id from public.league_discord d join public.leagues l on l.id = d.league_id
     where d.post_message_id is not null and (l.autodraft_completed_at is not null or l.autodraft_start_at <= now())
     limit 5
$$;
CREATE FUNCTION public.discord_save(p_league bigint, p_patch jsonb, p_new_post boolean DEFAULT false) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    update public.league_discord d set
        status          = coalesce(p_patch->>'status', d.status),
        guild_id        = case when p_patch ? 'guild_id' then p_patch->>'guild_id' else d.guild_id end,
        post_channel_id = case when p_patch ? 'post_channel_id' then p_patch->>'post_channel_id' else d.post_channel_id end,
        post_message_id = case when p_patch ? 'post_message_id' then p_patch->>'post_message_id' else d.post_message_id end,
        channel_id      = case when p_patch ? 'channel_id' then p_patch->>'channel_id' else d.channel_id end,
        given_access    = case when p_patch ? 'given_access' then array(select jsonb_array_elements_text(p_patch->'given_access')) else d.given_access end,
        busy_since      = case when p_patch ? 'busy' then null else d.busy_since end,
        posted_at       = case when p_new_post then now() else d.posted_at end
     where league_id = p_league;
    if p_new_post then
        insert into public.league_discord_posts (host_id, league_id, test)
        select l.commissioner_id, l.id, d.test from public.leagues l join public.league_discord d on d.league_id = l.id where l.id = p_league;
    end if;
end
$$;
CREATE FUNCTION public.end_roster_tx() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    perform set_config('gymcord.tx_id', '', true);
    perform set_config('gymcord.privileged', '', true);
end $$;
CREATE FUNCTION public.enforce_lineup_up_cap() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_up int; v_count int;
begin
    select up_count into v_up from public.league_rules_for_week(new.league_id, new.season_year, new.week_number);
    select count(*) into v_count from public.lineup_selections
     where league_member_id = new.league_member_id and season_year = new.season_year
       and week_number = new.week_number and event = new.event;
    if v_count >= v_up then
        raise exception 'Only % gymnasts can be up on % each week', v_up, new.event using errcode = 'check_violation';
    end if;
    return new;
end $$;
CREATE FUNCTION public.enforce_roster_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_league public.leagues;
    v_count int;
    v_priv boolean := coalesce(current_setting('gymcord.privileged', true), '') = 'on';
begin
    if tg_op = 'INSERT' then
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id) then
            return new;
        end if;
        perform 1 from public.league_members where id = new.league_member_id for update;
        select * into v_league from public.leagues where id = new.league_id;
        if not exists (select 1 from public.league_members where id = new.league_member_id and league_id = new.league_id) then
            raise exception 'That team is not in this league' using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.league_members where id = new.league_member_id and not is_playing) then
            raise exception 'The league host isn''t playing in this league, so they have no roster' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from public.gymnasts where id = new.gymnast_id and active) then
            raise exception 'That gymnast is not in the player pool' using errcode = 'check_violation';
        end if;
        select count(*) into v_count from public.roster_gymnasts where league_member_id = new.league_member_id;
        if v_count >= v_league.roster_size then
            raise exception 'Roster is full (% of % spots filled)', v_count, v_league.roster_size using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and v_league.draft_style = 'autodraft'
           and v_league.autodraft_completed_at is null and not public.is_admin() then
            raise exception 'This league drafts automatically. Add gymnasts to your draft list instead.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.no_trades_locked(new.league_id) then
            raise exception 'This league has no trades, so rosters are locked. Ask your league host if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked() then
            if v_league.trade_mode = 'waiver' then
                raise exception 'Rosters are locked for the season. Put in a waiver claim to add a gymnast.' using errcode = 'check_violation';
            elsif not v_league.late_roster_adds then
                raise exception 'Rosters are locked for the season. Ask your league host about roster moves.' using errcode = 'check_violation';
            end if;
        end if;
        if new.sort_order is null then
            select coalesce(max(sort_order), 0) + 1 into new.sort_order from public.roster_gymnasts where league_member_id = new.league_member_id;
        end if;
        return new;
    else
        if not v_priv and auth.uid() is not null and public.no_trades_locked(old.league_id)
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'This league has no trades, so rosters are locked. Ask your league host if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'Rosters are locked for the season. Drop a gymnast as part of a waiver claim, or ask your league host.' using errcode = 'check_violation';
        end if;
        return old;
    end if;
end $$;
CREATE FUNCTION public.enforce_roster_size() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
    v_roster_size integer;
    v_current_count integer;
begin
    select roster_size into v_roster_size
    from public.leagues
    where id = new.league_id;
    select count(*) into v_current_count
    from public.roster_gymnasts
    where league_member_id = new.league_member_id;
    if v_current_count >= v_roster_size then
        raise exception 'Roster is full (% of % spots filled)', v_current_count, v_roster_size
            using errcode = 'check_violation';
    end if;
    return new;
end;
$$;
CREATE FUNCTION public.guard_league_max_teams() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
    v_max int;
begin
    if not new.is_playing then return new; end if;
    if tg_op = 'UPDATE' and new.league_id = old.league_id and old.is_playing then return new; end if;
    select coalesce(max_teams, 50) into v_max from public.leagues where id = new.league_id for no key update;
    if (select count(*) from public.league_members
         where league_id = new.league_id and is_playing and id is distinct from new.id) >= v_max then
        raise exception 'This league is full' using errcode = 'check_violation';
    end if;
    return new;
end
$$;
CREATE FUNCTION public.guard_live_draft_members() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if auth.uid() is not null and exists (
        select 1 from public.live_drafts d join public.leagues l on l.id = d.league_id
         where d.league_id = case when tg_op = 'DELETE' then old.league_id else new.league_id end and d.phase = 'live') then
        if tg_op = 'INSERT' then
            raise exception 'This league is drafting right now. Try again when the draft is finished.' using errcode = 'check_violation';
        end if;
        raise exception 'You can''t leave while the draft is running' using errcode = 'check_violation';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
CREATE FUNCTION public.guard_live_draft_rosters() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_league bigint := case when tg_op = 'DELETE' then old.league_id else new.league_id end;
begin
    if coalesce(current_setting('gymcord.live_draft', true), '') <> 'on'
       and exists (select 1 from public.leagues where id = v_league and draft_style = 'live' and autodraft_completed_at is null)
       and (tg_op = 'INSERT' or exists (select 1 from public.league_members where id = old.league_member_id)) then
        raise exception 'This league has a live draft. Rosters fill up during the draft.' using errcode = 'check_violation';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
CREATE FUNCTION public.guard_live_draft_size() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if exists (select 1 from public.live_drafts where league_id = new.id and phase = 'live') then
        raise exception 'Roster size can''t change while the draft is running' using errcode = 'check_violation';
    end if;
    return new;
end $$;
CREATE FUNCTION public.guard_member_is_playing() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if tg_op = 'INSERT' then
        if not new.is_playing and not exists (select 1 from public.leagues where id = new.league_id and commissioner_id = new.user_id) then
            raise exception 'Only the league host can join without a team' using errcode = 'check_violation';
        end if;
    elsif new.is_playing is distinct from old.is_playing then
        new.is_playing := old.is_playing;
    end if;
    return new;
end $$;
CREATE FUNCTION public.guard_roster_row_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
    if auth.uid() is not null and coalesce(current_setting('gymcord.privileged', true), '') <> 'on'
       and (new.gymnast_id, new.league_id, new.league_member_id) is distinct from (old.gymnast_id, old.league_id, old.league_member_id) then
        raise exception 'You can only change the order of your roster' using errcode = '42501';
    end if;
    return new;
end $$;
CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    if new.raw_app_meta_data ->> 'provider' = 'email' then
        raise exception 'Log in with Discord' using errcode = 'check_violation';
    end if;
    insert into public.profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', 'Player'));
    return new;
end $$;
CREATE FUNCTION public.is_admin(p_user uuid DEFAULT auth.uid()) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select exists (select 1 from public.profiles where id = p_user and role = 'admin')
$$;
CREATE FUNCTION public.is_commissioner(p_league bigint, p_user uuid DEFAULT auth.uid()) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select exists (select 1 from public.leagues where id = p_league and commissioner_id = p_user)
        or public.is_admin(p_user)
$$;
CREATE FUNCTION public.is_outsider(p_user uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select case
        when p_user is null then false
        when m.override is not null then m.override = 'block'
        when exists (select 1 from public.profiles where id = p_user and role = 'admin')
          or exists (select 1 from public.qa_accounts where user_id = p_user) then false
        -- Everyone logs in with Discord, so an account without it didn't come through the site.
        when not exists (select 1 from auth.identities where user_id = p_user and provider = 'discord') then true
        else coalesce(not m.is_member, false) end
      from (select 1) one left join public.discord_membership m on m.user_id = p_user
$$;
CREATE FUNCTION public.is_qa_league(p_league bigint) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ select not exists (select 1 from public.league_members m
                         where m.league_id = p_league
                           and not exists (select 1 from public.qa_accounts q where q.user_id = m.user_id)) $$;
CREATE FUNCTION public.is_week_locked(p_season integer, p_week integer) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select public.app_now() >= public.lineup_lock_at(p_season, p_week)
$$;
CREATE FUNCTION public.league_rules_for_week(p_league bigint, p_season integer, p_week integer, OUT up_count integer, OUT count_score integer) RETURNS record
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select coalesce(p.up_count, l.up_count), coalesce(p.count_score, l.count_score)
      from public.leagues l
      left join lateral (select sp.up_count, sp.count_score from public.league_scoring_periods sp
                          where sp.league_id = l.id and sp.season_year = p_season and sp.from_week <= p_week
                          order by sp.from_week desc limit 1) p on true
     where l.id = p_league
$$;
CREATE FUNCTION public.limit_feedback() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    if (select count(*) from public.feedback where created_at > now() - interval '1 hour' and user_id is not distinct from new.user_id) >= 20 then
        raise exception 'Lots of feedback came in just now. Try again in an hour.' using errcode = 'check_violation';
    end if;
    new.created_at := now();
    return new;
end $$;
CREATE FUNCTION public.lineup_lock_at(p_season integer, p_week integer) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select ((public.season_first_friday(p_season) + (greatest(p_week, 1) - 1) * 7)::timestamp + time '09:00')
           at time zone 'America/New_York'
$$;
CREATE FUNCTION public.live_draft_apply(p_league bigint, p_gymnast bigint, p_auto boolean, p_timed_out boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    v_team bigint;
begin
    select * into d from public.live_drafts where league_id = p_league for update;
    v_team := public.live_draft_team(d, d.n);
    if not exists (select 1 from public.league_members where id = v_team) then
        v_team := null;
        p_gymnast := null;
    end if;
    if p_gymnast is not null then
        perform set_config('gymcord.tx_id', coalesce(d.tx_id::text, ''), true);
        perform set_config('gymcord.privileged', 'on', true);
        perform set_config('gymcord.live_draft', 'on', true);
        insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, v_team, p_gymnast);
        perform set_config('gymcord.live_draft', '', true);
        perform public.end_roster_tx();
    end if;
    insert into public.live_draft_picks (league_id, n, league_member_id, gymnast_id, auto, timed_out)
    values (p_league, d.n, v_team, p_gymnast, p_auto, p_timed_out);
    if d.n + 1 >= cardinality(d.team_ids) * d.rounds then
        update public.live_drafts
           set n = d.n + 1, phase = 'done', turn_ends_at = null, auto_at = null, paused_ms = null, completed_at = now()
         where league_id = p_league;
        update public.leagues set autodraft_completed_at = now() where id = p_league;
    else
        update public.live_drafts set n = d.n + 1 where league_id = p_league;
        if d.paused_ms is null then
            perform public.live_draft_set_clock(p_league, d.seconds * 1000);
        else
            -- A pick made while paused leaves the draft paused, with a full clock for the next team.
            update public.live_drafts set paused_ms = d.seconds * 1000 where league_id = p_league;
        end if;
    end if;
end $$;
CREATE FUNCTION public.live_draft_autopick(p_league bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    v_team bigint;
    v_pick bigint;
    v_on boolean;
begin
    select * into d from public.live_drafts where league_id = p_league;
    v_team := public.live_draft_team(d, d.n);
    v_on := coalesce((select autopick from public.live_draft_seats where league_member_id = v_team), false);
    select e.gymnast_id into v_pick
      from public.draft_list_entries e join public.gymnasts g on g.id = e.gymnast_id and g.active
     where e.league_member_id = v_team
       and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = e.gymnast_id)
     order by e.rank limit 1;
    if v_pick is null then
        select g.id into v_pick from public.gymnasts g
         where g.active and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
         order by (g.injury_status = 'healthy') desc, g.season_average desc nulls last, g.id limit 1;
    end if;
    perform public.live_draft_apply(p_league, v_pick, true, not v_on);
    -- Two missed turns in a row: that player is away, so stop making everyone wait out their clock.
    if not v_on and exists (select 1 from public.league_members where id = v_team) then
        insert into public.live_draft_seats (league_member_id, missed) values (v_team, 1)
        on conflict (league_member_id) do update
            set missed = live_draft_seats.missed + 1, autopick = live_draft_seats.missed + 1 >= 2;
    end if;
end $$;
CREATE TABLE public.live_drafts (
    league_id bigint NOT NULL,
    phase text DEFAULT 'lobby'::text NOT NULL,
    team_ids bigint[] DEFAULT '{}'::bigint[] NOT NULL,
    turn_order text DEFAULT 'snake'::text NOT NULL,
    rounds integer DEFAULT 0 NOT NULL,
    seconds integer DEFAULT 60 NOT NULL,
    n integer DEFAULT 0 NOT NULL,
    undos integer DEFAULT 0 NOT NULL,
    turn_ends_at timestamp with time zone,
    auto_at timestamp with time zone,
    paused_ms integer,
    tx_id bigint,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    CONSTRAINT live_drafts_phase_check CHECK ((phase = ANY (ARRAY['lobby'::text, 'live'::text, 'done'::text]))),
    CONSTRAINT live_drafts_seconds_check CHECK (((seconds >= 15) AND (seconds <= 600))),
    CONSTRAINT live_drafts_turn_order_check CHECK ((turn_order = ANY (ARRAY['snake'::text, 'rotating'::text, 'fixed'::text])))
);
CREATE FUNCTION public.live_draft_lock(p_league bigint, p_host_only boolean) RETURNS public.live_drafts
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    v_style text;
begin
    if auth.uid() is null then raise exception 'Log in to join the draft' using errcode = '42501'; end if;
    if p_host_only and not public.is_commissioner(p_league) then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    select draft_style into v_style from public.leagues where id = p_league for no key update;
    if v_style is distinct from 'live' then
        raise exception 'This league doesn''t have a live draft' using errcode = 'check_violation';
    end if;
    insert into public.live_drafts (league_id) values (p_league) on conflict do nothing;
    select * into d from public.live_drafts where league_id = p_league;
    return d;
end $$;
CREATE FUNCTION public.live_draft_pause(p_league bigint, p_paused boolean, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase = 'live' and p_paused and d.paused_ms is null then
        update public.live_drafts
           set paused_ms = greatest(1000, extract(epoch from turn_ends_at - clock_timestamp()) * 1000)::int, turn_ends_at = null, auto_at = null
         where league_id = p_league;
    elsif d.phase = 'live' and not p_paused and d.paused_ms is not null then
        perform public.live_draft_set_clock(p_league, d.paused_ms);
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;
CREATE FUNCTION public.live_draft_pick(p_league bigint, p_n integer, p_gymnast bigint, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    v_team bigint;
    v_mine boolean;
    v_name text;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    v_team := public.live_draft_team(d, d.n);
    v_mine := exists (select 1 from public.league_members where id = v_team and user_id = auth.uid());
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    if not v_mine and not public.is_commissioner(p_league) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null and not public.is_commissioner(p_league) then
        raise exception 'The draft is paused' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = p_gymnast;
        raise exception '% is already taken. Pick someone else.', v_name using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.gymnasts where id = p_gymnast and active) then
        raise exception 'That gymnast can''t be drafted' using errcode = 'check_violation';
    end if;
    perform public.live_draft_apply(p_league, p_gymnast, false, false);
    if v_mine then
        update public.live_draft_seats set missed = 0 where league_member_id = v_team;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;
CREATE FUNCTION public.live_draft_set_autopick(p_league bigint, p_on boolean, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    v_member bigint;
begin
    d := public.live_draft_lock(p_league, false);
    select id into v_member from public.league_members where league_id = p_league and user_id = auth.uid() and is_playing;
    if v_member is null then raise exception 'You don''t have a team in this league' using errcode = '42501'; end if;
    insert into public.live_draft_seats (league_member_id, autopick, missed) values (v_member, p_on, 0)
    on conflict (league_member_id) do update set autopick = excluded.autopick, missed = 0;
    if d.phase = 'live' and d.paused_ms is null and public.live_draft_team(d, d.n) = v_member then
        update public.live_drafts
           set auto_at = case when p_on then least(turn_ends_at, clock_timestamp() + interval '3 seconds') else turn_ends_at end
         where league_id = p_league;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;
CREATE FUNCTION public.live_draft_set_clock(p_league bigint, p_ms integer) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    update public.live_drafts d
       set paused_ms = null,
           turn_ends_at = clock_timestamp() + p_ms * interval '1 millisecond',
           auto_at = clock_timestamp() + case
               when (select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n))
               then least(p_ms, 3000) else p_ms end * interval '1 millisecond'
     where d.league_id = p_league
$$;
CREATE FUNCTION public.live_draft_settings(p_league bigint, p_member_ids bigint[] DEFAULT NULL::bigint[], p_order text DEFAULT NULL::text, p_seconds integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then raise exception 'The draft has already started' using errcode = 'check_violation'; end if;
    if p_member_ids is not null then perform public.set_draft_order(p_league, p_member_ids); end if;
    if p_order is not null then update public.leagues set draft_order = p_order where id = p_league; end if;
    if p_seconds is not null then update public.live_drafts set seconds = p_seconds where league_id = p_league; end if;
    return public.live_draft_view(p_league, null, null);
end $$;
CREATE FUNCTION public.live_draft_start(p_league bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    v_teams bigint[];
    v_tx bigint;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then return public.live_draft_view(p_league, null, null); end if;
    select array_agg(id order by coalesce(draft_position, 100000), id) into v_teams
      from public.league_members where league_id = p_league and is_playing;
    if coalesce(cardinality(v_teams), 0) < 2 then
        raise exception 'You need at least two teams to draft' using errcode = 'check_violation';
    end if;
    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Live draft');
    perform public.end_roster_tx();
    update public.live_drafts x
       set phase = 'live', team_ids = v_teams, turn_order = coalesce(l.draft_order, 'snake'), rounds = l.roster_size, tx_id = v_tx, started_at = now()
      from public.leagues l where x.league_id = p_league and l.id = p_league;
    perform public.live_draft_set_clock(p_league, d.seconds * 1000);
    return public.live_draft_view(p_league, null, null);
end $$;
CREATE FUNCTION public.live_draft_sync(p_league bigint, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer, p_here boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_member bigint;
begin
    if auth.uid() is null then raise exception 'Log in to join the draft' using errcode = '42501'; end if;
    -- One second of grace, so a tap at 0:00 still counts.
    if exists (select 1 from public.live_drafts where league_id = p_league and phase = 'live' and auto_at < clock_timestamp() - interval '1 second') then
        perform 1 from public.leagues where id = p_league for no key update;
        -- Checked again now that the league is locked: someone else may have just made this pick.
        if exists (select 1 from public.live_drafts where league_id = p_league and phase = 'live' and auto_at < clock_timestamp() - interval '1 second') then
            perform public.live_draft_autopick(p_league);
        end if;
    end if;
    -- After the pick, never before: holding a team row while waiting for the league lock would deadlock.
    select m.id into v_member from public.league_members m join public.leagues l on l.id = m.league_id
     where p_here and m.league_id = p_league and m.user_id = auth.uid() and m.is_playing and l.draft_style = 'live' and l.autodraft_completed_at is null;
    if v_member is not null then
        insert into public.live_draft_seats (league_member_id, seen_at) values (v_member, now())
        on conflict (league_member_id) do update set seen_at = now()
          where live_draft_seats.seen_at is null or live_draft_seats.seen_at < now() - interval '15 seconds';
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;
CREATE FUNCTION public.live_draft_team(d public.live_drafts, p_n integer) RETURNS bigint
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
    select d.team_ids[1 + case
        when d.turn_order = 'snake' and (p_n / t) % 2 = 1 then t - 1 - p_n % t
        when d.turn_order = 'rotating' then (p_n % t + p_n / t) % t
        else p_n % t end]
      from (select cardinality(d.team_ids) t) x
     where t > 0 and p_n < t * d.rounds
$$;
CREATE FUNCTION public.live_draft_undo(p_league bigint, p_n integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    d public.live_drafts;
    p public.live_draft_picks;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    -- A double tap takes back one pick, not two.
    if d.n = 0 or p_n is distinct from d.n then return public.live_draft_view(p_league, null, null); end if;
    delete from public.live_draft_picks where league_id = p_league and n = d.n - 1 returning * into p;
    if p.gymnast_id is not null then
        perform set_config('gymcord.tx_id', coalesce(d.tx_id::text, ''), true);
        perform set_config('gymcord.privileged', 'on', true);
        perform set_config('gymcord.live_draft', 'on', true);
        delete from public.roster_gymnasts where league_id = p_league and gymnast_id = p.gymnast_id;
        perform set_config('gymcord.live_draft', '', true);
        perform public.end_roster_tx();
        delete from public.league_transaction_items where transaction_id = d.tx_id and gymnast_id = p.gymnast_id;
    end if;
    update public.live_drafts
       set n = d.n - 1, undos = d.undos + 1, turn_ends_at = null, auto_at = null, paused_ms = d.seconds * 1000
     where league_id = p_league;
    return public.live_draft_view(p_league, null, null);
end $$;
CREATE FUNCTION public.live_draft_view(p_league bigint, p_have integer, p_undos integer) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    select jsonb_build_object(
        'now', floor(extract(epoch from clock_timestamp()) * 1000),
        'phase', coalesce(d.phase, 'lobby'),
        'teams', case when coalesce(d.phase, 'lobby') = 'lobby'
                 then coalesce((select jsonb_agg(m.id order by coalesce(m.draft_position, 100000), m.id)
                                  from public.league_members m where m.league_id = l.id and m.is_playing), '[]')
                 else to_jsonb(d.team_ids) end,
        'order', case when coalesce(d.phase, 'lobby') = 'lobby' then coalesce(l.draft_order, 'snake') else d.turn_order end,
        'rounds', case when coalesce(d.phase, 'lobby') = 'lobby' then l.roster_size else d.rounds end,
        'seconds', coalesce(d.seconds, 60),
        'n', coalesce(d.n, 0),
        'undos', coalesce(d.undos, 0),
        'ends_at', floor(extract(epoch from d.auto_at) * 1000),
        'paused_ms', d.paused_ms,
        'autopick', coalesce((select s.autopick from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                               where m.league_id = l.id and m.user_id = auth.uid()), false),
        'here', coalesce((select jsonb_agg(m.id) from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                           where m.league_id = l.id and s.seen_at > now() - interval '40 seconds'), '[]'),
        'from', x.from_n,
        'picks', coalesce((select jsonb_agg(jsonb_build_array(p.league_member_id, p.gymnast_id, p.auto) order by p.n)
                             from public.live_draft_picks p where p.league_id = l.id and p.n >= x.from_n), '[]'))
      from public.leagues l
      left join public.live_drafts d on d.league_id = l.id
      cross join lateral (select case when p_undos is distinct from coalesce(d.undos, 0) or p_have is null or p_have > coalesce(d.n, 0)
                                      then 0 else greatest(p_have, 0) end from_n) x
     where l.id = p_league
$$;
CREATE FUNCTION public.log_roster_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_tx bigint := nullif(current_setting('gymcord.tx_id', true), '')::bigint;
    v_row public.roster_gymnasts := case when tg_op = 'INSERT' then new else old end;
    v_team text;
begin
    if v_tx is null then
        if not public.rosters_locked() then return null; end if;
        select team_name into v_team from public.league_members where id = v_row.league_member_id;
        if v_team is null then return null; end if;
        insert into public.league_transactions (league_id, kind, actor_id)
        values (v_row.league_id, case when tg_op = 'INSERT' then 'add' else 'drop' end, auth.uid())
        returning id into v_tx;
    end if;
    select team_name into v_team from public.league_members where id = v_row.league_member_id;
    if v_team is null then return null; end if;
    insert into public.league_transaction_items (transaction_id, league_member_id, team_name, gymnast_id, action)
    values (v_tx, v_row.league_member_id, v_team, v_row.gymnast_id, case when tg_op = 'INSERT' then 'add' else 'drop' end);
    return null;
end $$;
CREATE FUNCTION public.members_only_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    -- Scheduled jobs and the server functions have no signed-in person, so they always pass.
    if auth.uid() is not null and public.membership_mode() = 'on' and public.is_outsider(auth.uid()) then
        raise exception 'Gymcord Fantasy is only for members of the Gymcord Discord' using errcode = '42501';
    end if;
    return null;
end $$;
CREATE FUNCTION public.membership_claim(p_user uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 25) RETURNS TABLE(user_id uuid, discord_id text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    with due as (
        select i.user_id, i.provider_id
          from auth.identities i
          join public.membership_settings s on s.id = 1 and (s.live_mode <> 'off' or s.test_mode <> 'off')
          left join public.discord_membership m on m.user_id = i.user_id
         where i.provider = 'discord'
           and case when p_user is not null
                    then i.user_id = p_user and coalesce(m.tried_at < now() - interval '3 seconds', true)
                    else coalesce(m.checked_at < now() - s.recheck, true) and coalesce(m.tried_at < now() - interval '10 minutes', true) end
         order by m.tried_at nulls first
         limit p_limit
    ), claimed as (
        insert into public.discord_membership as d (user_id, tried_at) select due.user_id, now() from due
        on conflict on constraint discord_membership_pkey do update set tried_at = now()
        returning d.user_id
    )
    select due.user_id, due.provider_id from due join claimed using (user_id)
$$;
CREATE FUNCTION public.membership_mode() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select case
        when s.live_mode = 'on' or (t.test and s.test_mode = 'on') then 'on'
        when s.live_mode = 'watch' or (t.test and s.test_mode = 'watch') then 'watch'
        else 'off' end
      from public.membership_settings s,
           (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test' as test) t
     where s.id = 1
$$;
CREATE FUNCTION public.membership_save(p_user uuid, p_is_member boolean) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    update public.discord_membership set is_member = p_is_member, checked_at = now() where user_id = p_user and p_is_member is not null
$$;
CREATE FUNCTION public.my_access() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select case when x.mode = 'off' then jsonb_build_object('mode', 'off', 'out', false) else jsonb_build_object(
        'mode', x.mode,
        'out', x.mode = 'on' and public.is_outsider(auth.uid()),
        'checked', m.checked_at is not null,
        'due', m.checked_at is null or not m.is_member or m.checked_at < now() - s.recheck) end
      from (select public.membership_mode() as mode) x
      join public.membership_settings s on s.id = 1
      left join public.discord_membership m on m.user_id = auth.uid()
$$;
CREATE FUNCTION public.next_waiver_run(p_league bigint) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select public.waiver_slot(l.waiver_process_day,
                              greatest(public.app_now(), public.lineup_lock_at(public.current_season(), 1)), true)
      from public.leagues l where l.id = p_league and l.trade_mode = 'waiver'
$$;
CREATE FUNCTION public.no_trades_locked(p_league bigint) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select l.trade_mode = 'none'
           and (public.rosters_locked() or (l.draft_style <> 'previously_drafted' and l.autodraft_completed_at is not null))
      from public.leagues l where l.id = p_league
$$;
CREATE FUNCTION public.on_test_date() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test'
       and exists (select 1 from public.qa_time_travel t
                   where t.user_id = auth.uid() and abs(extract(epoch from t.offset_interval)) > 60)
$$;
CREATE FUNCTION public.pending_trade_requests(p_league bigint) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select case when public.is_commissioner(p_league)
                then (select count(*)::int from public.trade_requests where league_id = p_league and status = 'pending') else 0 end
$$;
CREATE FUNCTION public.process_due_autodrafts() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare l record; n int := 0;
begin
    for l in select id from public.leagues where draft_style = 'autodraft' and autodraft_completed_at is null
               and autodraft_start_at is not null and autodraft_start_at <= now() loop
        begin
            perform pg_advisory_xact_lock(hashtext('autodraft'), l.id::int);
            perform public.run_autodraft_internal(l.id);
            n := n + 1;
        exception when others then
            raise warning 'autodraft failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $$;
CREATE FUNCTION public.process_due_waivers() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare l record; v_slot timestamptz; n int := 0;
begin
    for l in select * from public.leagues where trade_mode = 'waiver' loop
        v_slot := public.waiver_slot(l.waiver_process_day, now(), false);
        continue when v_slot < public.lineup_lock_at(public.current_season(), 1);
        continue when v_slot < now() - interval '3 days';
        -- A run time from before the league picked its current waiver day never counts.
        continue when v_slot < l.waiver_schedule_set_at;
        continue when exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot);
        begin
            perform pg_advisory_xact_lock(hashtext('waivers'), l.id::int);
            if not exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot) then
                perform public.run_waivers_internal(l.id, v_slot, null, null);
                n := n + 1;
            end if;
        exception when others then
            raise warning 'waivers failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $$;
CREATE FUNCTION public.process_live_drafts() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    r record;
    d public.live_drafts;
    v_picks int := 0;
begin
    for r in select league_id from public.live_drafts where phase = 'live' and auto_at < clock_timestamp() - interval '10 seconds' loop
        begin
            perform 1 from public.leagues where id = r.league_id for no key update;
            for i in 1 .. 100 loop
                select * into d from public.live_drafts where league_id = r.league_id;
                exit when d.phase <> 'live' or d.auto_at is null;
                -- First the turn that's overdue, then any teams on autopick after it.
                exit when d.auto_at > clock_timestamp()
                      and not coalesce((select autopick from public.live_draft_seats where league_member_id = public.live_draft_team(d, d.n)), false);
                perform public.live_draft_autopick(r.league_id);
                v_picks := v_picks + 1;
            end loop;
        exception when others then
            raise warning 'live draft failed for league %: %', r.league_id, sqlerrm;
        end;
    end loop;
    return v_picks;
end $$;
CREATE FUNCTION public.process_waivers_now(p_league bigint, p_request uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_run public.waiver_runs; v_id bigint;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can process waivers' using errcode = '42501';
    end if;
    if not exists (select 1 from public.leagues where id = p_league and trade_mode = 'waiver') then
        raise exception 'This league does not use the waiver wire' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtext('waivers'), p_league::int);
    select * into v_run from public.waiver_runs where request_id = p_request;
    if found then
        return jsonb_build_object('run_id', v_run.id, 'awarded', v_run.awarded, 'failed', v_run.failed, 'repeat', true);
    end if;
    v_id := public.run_waivers_internal(p_league, null, p_request, auth.uid());
    select * into v_run from public.waiver_runs where id = v_id;
    return jsonb_build_object('run_id', v_run.id, 'awarded', v_run.awarded, 'failed', v_run.failed, 'repeat', false);
end $$;
CREATE FUNCTION public.replace_lineups(p_member bigint, p_season integer, p_weeks integer[], p_picks jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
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
CREATE FUNCTION public.request_trade(p_league bigint, p_drop bigint[], p_add bigint[], p_reason text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_me bigint; v_problem text; v_id bigint;
begin
    select id into v_me from public.league_members where league_id = p_league and user_id = auth.uid();
    if v_me is null then
        raise exception 'You are not in this league' using errcode = '42501';
    end if;
    if exists (select 1 from public.leagues where id = p_league and trade_mode = 'none') then
        raise exception 'This league has no trades' using errcode = 'check_violation';
    end if;
    if not public.trade_requests_open(p_league) then
        raise exception 'This league uses waiver claims for every roster change' using errcode = 'check_violation';
    end if;
    if not public.rosters_locked() then
        raise exception 'Trades open when the season starts. Until Week 1 locks, change your roster from your roster page.' using errcode = 'check_violation';
    end if;
    p_drop := coalesce(p_drop, '{}'); p_add := coalesce(p_add, '{}');
    if cardinality(p_add) = 0 then
        raise exception 'Pick at least one gymnast from the draft pool' using errcode = 'check_violation';
    end if;
    if (select count(distinct x) from unnest(p_drop || p_add) x) <> cardinality(p_drop) + cardinality(p_add) then
        raise exception 'A gymnast appears twice in this request' using errcode = 'check_violation';
    end if;
    if coalesce(length(trim(p_reason)), 0) < 3 then
        raise exception 'Tell your league host why you are asking' using errcode = 'check_violation';
    end if;
    if (select count(*) from public.trade_requests where league_member_id = v_me and status = 'pending') >= 5 then
        raise exception 'You can have up to 5 open requests' using errcode = 'check_violation';
    end if;
    v_problem := public.trade_request_problem(p_league, v_me, p_drop, p_add);
    if v_problem is not null then
        raise exception '%', v_problem using errcode = 'check_violation';
    end if;
    insert into public.trade_requests (league_id, league_member_id, drop_ids, add_ids, reason)
    values (p_league, v_me, p_drop, p_add, trim(p_reason)) returning id into v_id;
    return v_id;
end $$;
CREATE FUNCTION public.resolve_ncaa_team(p_name text) RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select coalesce(
        (select id from public.ncaa_teams
          where lower(trim(p_name)) in (lower(slug), lower(short_name), lower(name))
          order by (lower(short_name) = lower(trim(p_name))) desc, id limit 1),
        (select ncaa_team_id from public.ncaa_team_aliases where alias = lower(trim(p_name)))
    );
$$;
CREATE FUNCTION public.review_trade_request(p_id bigint, p_approve boolean, p_note text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare r public.trade_requests; v_problem text; v_tx bigint; g bigint; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
    select * into r from public.trade_requests where id = p_id for update;
    if r.id is null or not public.is_commissioner(r.league_id) then
        raise exception 'Only the league host can review trade requests' using errcode = '42501';
    end if;
    if r.status <> 'pending' then
        return r.status;
    end if;
    if not p_approve then
        update public.trade_requests set status = 'declined', result_note = v_note, decided_by = auth.uid(), updated_at = now() where id = p_id;
        return 'declined';
    end if;
    perform 1 from public.leagues where id = r.league_id for update;
    v_problem := public.trade_request_problem(r.league_id, r.league_member_id, r.drop_ids, r.add_ids);
    if v_problem is not null then
        update public.trade_requests set status = 'failed', result_note = v_problem, decided_by = auth.uid(), updated_at = now() where id = p_id;
        return 'failed';
    end if;
    v_tx := public.begin_roster_tx(r.league_id, 'trade', coalesce(v_note, r.reason));
    foreach g in array r.drop_ids loop
        delete from public.roster_gymnasts where league_member_id = r.league_member_id and gymnast_id = g;
    end loop;
    foreach g in array r.add_ids loop
        insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (r.league_id, r.league_member_id, g);
    end loop;
    perform public.end_roster_tx();
    update public.trade_requests set status = 'approved', result_note = v_note, transaction_id = v_tx, decided_by = auth.uid(), updated_at = now() where id = p_id;
    update public.trade_requests set status = 'failed', result_note = 'A gymnast you asked for joined another team', updated_at = now()
     where league_id = r.league_id and status = 'pending' and add_ids && r.add_ids;
    return 'approved';
end $$;
CREATE FUNCTION public.rosters_locked() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select public.app_now() >= public.lineup_lock_at(public.current_season(), 1)
$$;
CREATE FUNCTION public.run_autodraft_internal(p_league bigint) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_league public.leagues;
    v_base bigint[];
    v_order bigint[];
    v_round int := 0;
    v_member bigint;
    v_pick bigint;
    v_picks int := 0;
    v_any boolean;
    v_tx bigint;
    n int;
begin
    select * into v_league from public.leagues where id = p_league for update;
    if v_league.autodraft_completed_at is not null then return 0; end if;
    if v_league.random_draft_order then
        update public.league_members m set draft_position = x.n
          from (select id, row_number() over (order by random()) as n
                  from public.league_members where league_id = p_league and is_playing) x
         where m.id = x.id;
    end if;
    select coalesce(array_agg(id order by coalesce(draft_position, 100000), id), '{}') into v_base
      from public.league_members where league_id = p_league and is_playing;
    n := coalesce(array_length(v_base, 1), 0);
    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Autodraft');
    loop
        v_round := v_round + 1;
        v_any := false;
        if v_league.draft_order = 'snake' and v_round % 2 = 0 then
            select array_agg(v_base[i] order by i desc) into v_order from generate_subscripts(v_base, 1) i;
        elsif v_league.draft_order = 'rotating' and n > 0 then
            v_order := v_base[((v_round - 1) % n) + 1:n] || v_base[1:((v_round - 1) % n)];
        else
            v_order := v_base;
        end if;
        foreach v_member in array v_order loop
            continue when (select count(*) from public.roster_gymnasts where league_member_id = v_member) >= v_league.roster_size;
            v_pick := null;
            select d.gymnast_id into v_pick from public.draft_list_entries d join public.gymnasts g on g.id = d.gymnast_id and g.active
             where d.league_member_id = v_member
               and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = d.gymnast_id)
             order by d.rank limit 1;
            if v_pick is null then
                select g.id into v_pick from public.gymnasts g
                 where g.active and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
                 order by (g.injury_status = 'healthy') desc, g.season_average desc nulls last, g.id limit 1;
            end if;
            continue when v_pick is null;
            insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, v_member, v_pick);
            v_picks := v_picks + 1;
            v_any := true;
        end loop;
        exit when not v_any or v_round > 60;
    end loop;
    perform public.end_roster_tx();
    update public.leagues set autodraft_completed_at = now() where id = p_league;
    return v_picks;
end $$;
CREATE FUNCTION public.run_autodraft_now(p_league bigint) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can start the draft' using errcode = '42501';
    end if;
    if not exists (select 1 from public.leagues where id = p_league and draft_style = 'autodraft') then
        raise exception 'This league does not use autodraft' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtext('autodraft'), p_league::int);
    return public.run_autodraft_internal(p_league);
end $$;
CREATE FUNCTION public.run_waivers_internal(p_league bigint, p_scheduled_for timestamp with time zone, p_request uuid, p_actor uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_league public.leagues;
    v_run bigint;
    v_base bigint[];
    v_order bigint[];
    v_round int := 0;
    v_awarded_in_round int;
    v_member bigint;
    c record;
    v_size int;
    v_tx bigint;
    v_awarded int := 0;
    v_failed int := 0;
    v_log jsonb := '[]'::jsonb;
    v_team text;
    v_taken_by text;
begin
    select * into v_league from public.leagues where id = p_league for update;
    insert into public.waiver_runs (league_id, scheduled_for, request_id, triggered_by)
    values (p_league, p_scheduled_for, p_request, p_actor) returning id into v_run;
    perform set_config('gymcord.privileged', 'on', true);
    v_base := public.waiver_base_order(p_league);
    loop
        v_round := v_round + 1;
        v_awarded_in_round := 0;
        v_order := public.waiver_round_order(v_base, coalesce(v_league.waiver_priority, 'reverse_fixed'), v_round);
        foreach v_member in array v_order loop
            for c in select * from public.waiver_claims
                      where league_member_id = v_member and status = 'pending' and league_id = p_league
                      order by rank, id for update loop
                v_taken_by := null;
                if not exists (select 1 from public.gymnasts where id = c.add_gymnast_id and active) then
                    update public.waiver_claims set status = 'invalid', result_note = 'That gymnast is no longer in the draft pool', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                select m.team_name into v_taken_by from public.roster_gymnasts r join public.league_members m on m.id = r.league_member_id
                 where r.league_id = p_league and r.gymnast_id = c.add_gymnast_id;
                if v_taken_by is not null then
                    update public.waiver_claims set status = 'lost', result_note = case when exists (select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.add_gymnast_id) then 'You already got this gymnast with another claim' else 'Claimed by ' || v_taken_by end, run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if c.drop_gymnast_id is not null and not exists (
                    select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id) then
                    update public.waiver_claims set status = 'invalid', result_note = 'The gymnast you meant to drop already left your roster', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                select count(*) into v_size from public.roster_gymnasts where league_member_id = v_member;
                if c.drop_gymnast_id is null and v_size >= v_league.roster_size then
                    update public.waiver_claims set status = 'invalid', result_note = 'Roster was full and the claim had no drop', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                insert into public.league_transactions (league_id, kind, actor_id, note, waiver_run_id)
                values (p_league, 'waiver', p_actor, null, v_run) returning id into v_tx;
                perform set_config('gymcord.tx_id', v_tx::text, true);
                if c.drop_gymnast_id is not null then
                    delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;
                end if;
                insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, v_member, c.add_gymnast_id);
                perform set_config('gymcord.tx_id', '', true);
                update public.waiver_claims set status = 'won', result_note = 'Round ' || v_round, run_id = v_run where id = c.id;
                select team_name into v_team from public.league_members where id = v_member;
                v_log := v_log || jsonb_build_object('round', v_round, 'team', v_team, 'claim', c.id);
                v_awarded := v_awarded + 1;
                v_awarded_in_round := v_awarded_in_round + 1;
                if c.drop_gymnast_id is not null then
                    update public.waiver_claims set status = 'invalid', result_note = 'That drop was used by a claim that won', run_id = v_run
                     where league_member_id = v_member and status = 'pending' and drop_gymnast_id = c.drop_gymnast_id;
                end if;
                exit;
            end loop;
        end loop;
        exit when v_awarded_in_round = 0 or v_round > 200;
    end loop;
    perform set_config('gymcord.privileged', '', true);
    update public.waiver_runs set finished_at = now(), awarded = v_awarded, failed = v_failed, log = v_log where id = v_run;
    return v_run;
end $$;
CREATE FUNCTION public.save_draft_list(p_member bigint, p_gymnast_ids bigint[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if not exists (select 1 from public.league_members where id = p_member and user_id = auth.uid()) then
        raise exception 'That isn''t your team' using errcode = '42501';
    end if;
    perform 1 from public.league_members where id = p_member for no key update;
    delete from public.draft_list_entries where league_member_id = p_member;
    insert into public.draft_list_entries (league_member_id, gymnast_id, rank)
    select p_member, x.id, min(x.i) from unnest(p_gymnast_ids) with ordinality x(id, i) join public.gymnasts g on g.id = x.id group by x.id;
end $$;
CREATE FUNCTION public.season_first_friday(p_season integer) RETURNS date
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select make_date(p_season, 1, 2) + ((5 - extract(dow from make_date(p_season, 1, 2))::int + 7) % 7)
$$;
CREATE FUNCTION public.season_year_for_meet_date(meet_date date) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select extract(year from meet_date)::int;
$$;
CREATE FUNCTION public.set_draft_order(p_league bigint, p_member_ids bigint[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare i int;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can set the draft order' using errcode = '42501';
    end if;
    if (select count(*) from public.league_members where league_id = p_league and is_playing) <> coalesce(array_length(p_member_ids, 1), 0)
       or exists (select 1 from unnest(p_member_ids) x where x not in (select id from public.league_members where league_id = p_league and is_playing)) then
        raise exception 'The order has to list every team exactly once' using errcode = 'check_violation';
    end if;
    update public.leagues set random_draft_order = false
     where id = p_league and random_draft_order and autodraft_completed_at is null;
    for i in 1 .. array_length(p_member_ids, 1) loop
        update public.league_members set draft_position = i where id = p_member_ids[i] and league_id = p_league;
    end loop;
end $$;
CREATE FUNCTION public.set_time_travel(p_as_of timestamp with time zone) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    if auth.uid() is null then
        raise exception 'Log in to pick a test date' using errcode = '42501';
    end if;
    if p_as_of is null then
        delete from public.qa_time_travel where user_id = auth.uid();
    else
        insert into public.qa_time_travel (user_id, offset_interval) values (auth.uid(), p_as_of - now())
        on conflict (user_id) do update set offset_interval = excluded.offset_interval, updated_at = now();
    end if;
    return public.app_now();
end $$;
CREATE FUNCTION public.stamp_waiver_schedule() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
    if tg_op = 'INSERT' then
        new.waiver_schedule_set_at := now();
    elsif new.trade_mode is distinct from old.trade_mode
       or new.waiver_process_day is distinct from old.waiver_process_day then
        new.waiver_schedule_set_at := now();
    end if;
    return new;
end $$;
CREATE FUNCTION public.test_date_write_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
    lid bigint;
begin
    if not public.on_test_date() then
        return coalesce(new, old);
    end if;
    if tg_table_name = 'leagues' then
        lid := coalesce(new.id, old.id);
    elsif tg_table_name in ('draft_list_entries', 'live_draft_seats') then
        select m.league_id into lid from public.league_members m
        where m.id = case when tg_op = 'DELETE' then old.league_member_id else new.league_member_id end;
    else
        lid := case when tg_op = 'DELETE' then old.league_id else new.league_id end;
    end if;
    if lid is not null and public.is_qa_league(lid) then
        return coalesce(new, old);
    end if;
    raise exception 'You''re on a test date, so this league is look-only. Go back to today to make changes.'
        using errcode = '42501';
end $$;
CREATE FUNCTION public.trade_request_problem(p_league bigint, p_member bigint, p_drop bigint[], p_add bigint[]) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_size int; v_n int; v_name text; g bigint;
begin
    select roster_size into v_size from public.leagues where id = p_league;
    foreach g in array p_drop loop
        if not exists (select 1 from public.roster_gymnasts where league_member_id = p_member and gymnast_id = g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' is no longer on the roster';
        end if;
    end loop;
    foreach g in array p_add loop
        if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' is no longer in the draft pool';
        end if;
        if not exists (select 1 from public.gymnasts where id = g and active) then
            return 'A requested gymnast is not in the player pool';
        end if;
    end loop;
    select count(*) into v_n from public.roster_gymnasts where league_member_id = p_member;
    if v_n - cardinality(p_drop) + cardinality(p_add) > v_size then
        return 'The roster would have more than ' || v_size || ' gymnasts';
    end if;
    return null;
end $$;
CREATE FUNCTION public.trade_requests_open(p_league bigint) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select l.trade_mode = 'no_trades' or (l.trade_mode = 'waiver' and coalesce(l.manual_injury_trades, false))
      from public.leagues l where l.id = p_league
$$;
CREATE FUNCTION public.uncommitted_not_in_pool() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if new.ncaa_team_id is not null and exists (select 1 from public.ncaa_teams where id = new.ncaa_team_id and name = 'Uncommitted') then
        new.active := false;
    end if;
    return new;
end $$;
CREATE FUNCTION public.update_league_settings(p_league bigint, p_patch jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    v_league public.leagues;
    v_season int := public.current_season();
    v_next_week int;
    v_max_roster int;
    v_new_up int; v_new_count int; v_new_size int;
    v_draft_at timestamptz;
    v_deadline timestamptz;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can change league settings' using errcode = '42501';
    end if;
    select * into v_league from public.leagues where id = p_league for update;
    if p_patch ? 'autodraft_start_at' then
        if v_league.draft_style not in ('autodraft', 'live') then
            raise exception 'This league doesn''t draft on the site' using errcode = 'check_violation';
        end if;
        if v_league.autodraft_completed_at is not null then
            raise exception 'The draft has already run' using errcode = 'check_violation';
        end if;
        v_draft_at := (p_patch->>'autodraft_start_at')::timestamptz;
        v_deadline := ((public.season_first_friday(v_season) - 1) + time '12:00') at time zone 'America/New_York';
        if v_draft_at is null or v_draft_at <= public.app_now() then
            raise exception 'Pick a draft time in the future' using errcode = 'check_violation';
        end if;
        if v_draft_at > v_deadline then
            raise exception 'The draft has to be by noon Eastern on %', to_char(v_deadline at time zone 'America/New_York', 'Mon FMDD') using errcode = 'check_violation';
        end if;
    end if;
    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);
    v_new_up := coalesce((p_patch->>'up_count')::int, v_league.up_count);
    v_new_count := coalesce((p_patch->>'count_score')::int, v_league.count_score);
    select coalesce(max(cnt), 0) into v_max_roster from (
        select count(*) cnt from public.roster_gymnasts where league_id = p_league group by league_member_id) t;
    if v_new_size < v_max_roster then
        raise exception 'Roster size can''t go below % because a team already has % gymnasts', v_max_roster, v_max_roster using errcode = 'check_violation';
    end if;
    if v_new_size < 5 or v_new_size > 50 then raise exception 'Roster size must be 5 to 50' using errcode = 'check_violation'; end if;
    if v_new_up < 1 or v_new_up > v_new_size then raise exception 'UP must be between 1 and the roster size' using errcode = 'check_violation'; end if;
    if v_new_count < 1 or v_new_count > v_new_up then raise exception 'COUNT must be between 1 and UP' using errcode = 'check_violation'; end if;
    if p_patch ? 'name' and coalesce(length(trim(p_patch->>'name')), 0) < 2 then
        raise exception 'League name is too short' using errcode = 'check_violation';
    end if;
    if (v_new_up <> v_league.up_count or v_new_count <> v_league.count_score) and public.rosters_locked() then
        v_next_week := public.current_lineup_week(v_season);
        if not exists (select 1 from public.league_scoring_periods where league_id = p_league and season_year = v_season) then
            insert into public.league_scoring_periods (league_id, season_year, from_week, up_count, count_score)
            values (p_league, v_season, 1, v_league.up_count, v_league.count_score);
        end if;
        insert into public.league_scoring_periods (league_id, season_year, from_week, up_count, count_score)
        values (p_league, v_season, v_next_week, v_new_up, v_new_count)
        on conflict (league_id, season_year, from_week) do update set up_count = excluded.up_count, count_score = excluded.count_score;
        if v_new_up < v_league.up_count then
            delete from public.lineup_selections ls using (
                select id, row_number() over (partition by league_member_id, season_year, week_number, event order by created_at, id) rn
                  from public.lineup_selections
                 where league_id = p_league and season_year = v_season and week_number >= v_next_week) x
             where ls.id = x.id and x.rn > v_new_up;
        end if;
    elsif v_new_up < v_league.up_count then
        delete from public.lineup_selections ls using (
            select id, row_number() over (partition by league_member_id, season_year, week_number, event order by created_at, id) rn
              from public.lineup_selections where league_id = p_league and season_year = v_season) x
         where ls.id = x.id and x.rn > v_new_up;
    end if;
    update public.leagues set
        name = coalesce(nullif(trim(p_patch->>'name'), ''), name),
        league_icon = coalesce(p_patch->>'league_icon', league_icon),
        roster_size = v_new_size,
        up_count = v_new_up,
        count_score = v_new_count,
        trade_mode = coalesce(p_patch->>'trade_mode', trade_mode),
        waiver_process_day = coalesce(p_patch->>'waiver_process_day', waiver_process_day),
        waiver_priority = coalesce(p_patch->>'waiver_priority', waiver_priority),
        late_roster_adds = coalesce((p_patch->>'late_roster_adds')::boolean, late_roster_adds),
        manual_injury_trades = coalesce((p_patch->>'manual_injury_trades')::boolean, manual_injury_trades),
        theme_text = case when p_patch ? 'theme_text' then nullif(trim(p_patch->>'theme_text'), '') else theme_text end,
        other_trade_rules = case when p_patch ? 'other_trade_rules' then nullif(trim(p_patch->>'other_trade_rules'), '') else other_trade_rules end,
        autodraft_start_at = coalesce(v_draft_at, autodraft_start_at),
        settings_updated_at = now()
     where id = p_league;
    if p_patch->>'trade_mode' = 'none' then
        update public.trade_requests set status = 'cancelled', result_note = 'League turned off trades', updated_at = now()
         where league_id = p_league and status = 'pending';
    end if;
    if coalesce(p_patch->>'trade_mode', v_league.trade_mode) <> 'waiver' then
        perform set_config('gymcord.privileged', 'on', true);
        update public.waiver_claims set status = 'cancelled', result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending';
        perform set_config('gymcord.privileged', '', true);
    end if;
end $$;
CREATE FUNCTION public.use_random_draft_order(p_league bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can set the draft order' using errcode = '42501';
    end if;
    update public.leagues set random_draft_order = true
     where id = p_league and draft_style = 'autodraft' and autodraft_completed_at is null;
    if not found then
        raise exception 'Only an autodraft that hasn''t run yet can use a random order' using errcode = 'check_violation';
    end if;
end $$;
CREATE FUNCTION public.validate_waiver_claim() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_league public.leagues; v_owner uuid; v_pending int;
begin
    if tg_op = 'UPDATE' and old.status <> 'pending' then
        raise exception 'This claim was already processed' using errcode = 'check_violation';
    end if;
    if coalesce(current_setting('gymcord.privileged', true), '') = 'on' then
        new.updated_at := now();
        return new;
    end if;
    select * into v_league from public.leagues where id = new.league_id;
    select user_id into v_owner from public.league_members where id = new.league_member_id and league_id = new.league_id;
    if v_owner is null or v_owner <> auth.uid() then
        raise exception 'You can only file claims for your own team' using errcode = '42501';
    end if;
    if v_league.trade_mode <> 'waiver' then
        raise exception 'This league does not use the waiver wire' using errcode = 'check_violation';
    end if;
    if new.status not in ('pending', 'cancelled') then
        raise exception 'Claims can only be filed or cancelled' using errcode = 'check_violation';
    end if;
    if new.status = 'pending' then
        if tg_op = 'INSERT' and not public.rosters_locked() then
            raise exception 'Waiver claims open when the season starts. Until Week 1 locks, change your roster from your roster page.' using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then
            raise exception 'That gymnast is already on a team in this league' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from public.gymnasts where id = new.add_gymnast_id and active) then
            raise exception 'That gymnast is not in the player pool' using errcode = 'check_violation';
        end if;
        if new.drop_gymnast_id is not null and not exists (
            select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = new.drop_gymnast_id) then
            raise exception 'You can only drop a gymnast on your roster' using errcode = 'check_violation';
        end if;
        select count(*) into v_pending from public.waiver_claims
         where league_member_id = new.league_member_id and status = 'pending' and id <> coalesce(new.id, -1);
        if v_pending >= 15 then
            raise exception 'You can have up to 15 pending claims' using errcode = 'check_violation';
        end if;
    end if;
    new.updated_at := now();
    return new;
end $$;
CREATE FUNCTION public.waiver_base_order(p_league bigint) RETURNS bigint[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select coalesce(array_agg(m.id order by coalesce(t.total, 0) asc,
                                          coalesce(m.draft_position, 100000) desc, m.id desc), '{}')
      from public.league_members m
      left join (select league_member_id, sum(total) as total from public.team_week_scores
                  where league_id = p_league and season_year = public.current_season()
                  group by league_member_id) t on t.league_member_id = m.id
     where m.league_id = p_league and m.is_playing
$$;
CREATE FUNCTION public.waiver_pending_counts(p_league bigint) RETURNS TABLE(league_member_id bigint, pending integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
    select m.id, count(c.id)::int from public.league_members m
      left join public.waiver_claims c on c.league_member_id = m.id and c.status = 'pending'
     where m.league_id = p_league
       and (exists (select 1 from public.league_members me where me.league_id = p_league and me.user_id = auth.uid()) or public.is_admin())
     group by m.id
$$;
CREATE FUNCTION public.waiver_round_order(p_base bigint[], p_method text, p_round integer) RETURNS bigint[]
    LANGUAGE plpgsql IMMUTABLE
    AS $$
declare n int := coalesce(array_length(p_base, 1), 0); k int; v bigint[];
begin
    if n = 0 then return p_base; end if;
    if p_method = 'reverse_snake' and p_round % 2 = 0 then
        select array_agg(p_base[i] order by i desc) into v from generate_subscripts(p_base, 1) i;
        return v;
    elsif p_method = 'reverse_rotating' then
        k := (p_round - 1) % n;
        return p_base[k + 1:n] || p_base[1:k];
    end if;
    return p_base;
end $$;
CREATE FUNCTION public.waiver_slot(p_day text, p_at timestamp with time zone, p_next boolean) RETURNS timestamp with time zone
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
    v_dow int := case left(lower(coalesce(p_day, 'wed')), 3)
        when 'mon' then 0 when 'tue' then 1 when 'wed' then 2 when 'thu' then 3
        when 'fri' then 4 when 'sat' then 5 when 'sun' then 6 else 2 end;
    v_local timestamp := p_at at time zone 'America/New_York';
    v_slot timestamptz := ((date_trunc('week', v_local) + v_dow * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York';
begin
    if p_next then
        if v_slot <= p_at then v_slot := ((date_trunc('week', v_local) + (v_dow + 7) * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York'; end if;
    else
        if v_slot > p_at then v_slot := ((date_trunc('week', v_local) + (v_dow - 7) * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York'; end if;
    end if;
    return v_slot;
end $$;
CREATE FUNCTION public.week_number_for_meet_date(meet_date date) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
    with season as (
        select make_date(extract(year from meet_date)::int, 1, 2) as season_start
    ),
    lock as (
        select season_start + ((5 - extract(dow from season_start)::int + 7) % 7) as first_friday
        from season
    )
    select case
        when meet_date < first_friday then 0
        else ((meet_date - first_friday) / 7) + 1
    end
    from lock;
$$;
CREATE TABLE public.discord_membership (
    user_id uuid NOT NULL,
    is_member boolean,
    checked_at timestamp with time zone,
    tried_at timestamp with time zone,
    override text,
    CONSTRAINT discord_membership_override_check CHECK ((override = ANY (ARRAY['allow'::text, 'block'::text])))
);
CREATE TABLE public.draft_list_entries (
    league_member_id bigint NOT NULL,
    gymnast_id bigint NOT NULL,
    rank integer NOT NULL
);
CREATE TABLE public.feedback (
    id bigint NOT NULL,
    user_id uuid,
    page_path text NOT NULL,
    message text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.feedback ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.feedback_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.sample_scores (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    gymnast_id bigint NOT NULL,
    event text NOT NULL,
    season_year integer DEFAULT 2026,
    week_number integer NOT NULL,
    score numeric NOT NULL,
    meet_date date,
    meet_name text,
    opponent text,
    import_batch_id bigint,
    location text
);
CREATE TABLE public.scores (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    gymnast_id bigint NOT NULL,
    event text NOT NULL,
    season_year integer DEFAULT 2026,
    week_number integer NOT NULL,
    score numeric NOT NULL,
    meet_date date,
    meet_name text,
    opponent text,
    import_batch_id bigint,
    location text,
    CONSTRAINT scores_event_check CHECK ((event = ANY (ARRAY['vault'::text, 'bars'::text, 'beam'::text, 'floor'::text]))),
    CONSTRAINT scores_location_check CHECK ((location = ANY (ARRAY['home'::text, 'away'::text])))
);
CREATE VIEW public.gymnast_event_week_scores AS
 SELECT gymnast_id,
    season_year,
    week_number,
    event,
    max(score) AS score,
    min(meet_date) AS meet_date,
    min(location) AS location
   FROM ( SELECT scores.gymnast_id,
            scores.season_year,
            scores.week_number,
            scores.event,
            scores.score,
            scores.meet_date,
            scores.location
           FROM public.scores
        UNION ALL
         SELECT m.gymnast_id,
            m.season_year,
            m.week_number,
            m.event,
            m.score,
            m.meet_date,
            m.location
           FROM public.sample_scores m
          WHERE (( SELECT (COALESCE(((NULLIF(current_setting('request.headers'::text, true), ''::text))::json ->> 'x-gymcord-site'::text), ''::text) = 'test'::text)) AND (NOT (EXISTS ( SELECT 1
                   FROM public.scores r
                  WHERE ((r.gymnast_id = m.gymnast_id) AND (r.season_year = m.season_year) AND (r.week_number = m.week_number) AND (r.event = m.event))))))) s
  WHERE ((meet_date IS NULL) OR (meet_date <= (( SELECT public.app_now() AS app_now))::date))
  GROUP BY gymnast_id, season_year, week_number, event;
CREATE VIEW public.gymnast_aa_week_scores WITH (security_invoker='true') AS
 SELECT gymnast_id,
    season_year,
    week_number,
    sum(score) AS score,
    min(meet_date) AS meet_date,
    min(location) AS location
   FROM public.gymnast_event_week_scores
  GROUP BY gymnast_id, season_year, week_number
 HAVING (count(*) = 4);
CREATE TABLE public.gymnast_club_highs (
    gymnast_id bigint NOT NULL,
    level text NOT NULL,
    vault numeric(5,3),
    bars numeric(5,3),
    beam numeric(5,3),
    floor numeric(5,3),
    aa numeric(6,3),
    source_url text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE VIEW public.gymnast_event_scores_all WITH (security_invoker='true') AS
 WITH s AS (
         SELECT scores.gymnast_id,
            scores.season_year,
            scores.week_number,
            scores.event,
            scores.score,
            scores.meet_date,
            scores.location
           FROM public.scores
          WHERE ((scores.meet_date IS NULL) OR (scores.meet_date <= (( SELECT public.app_now() AS app_now))::date))
        UNION ALL
         SELECT w.gymnast_id,
            w.season_year,
            w.week_number,
            w.event,
            w.score,
            w.meet_date,
            w.location
           FROM public.gymnast_event_week_scores w
          WHERE (( SELECT (COALESCE(((NULLIF(current_setting('request.headers'::text, true), ''::text))::json ->> 'x-gymcord-site'::text), ''::text) = 'test'::text)) AND (NOT (EXISTS ( SELECT 1
                   FROM public.scores r
                  WHERE ((r.gymnast_id = w.gymnast_id) AND (r.season_year = w.season_year) AND (r.week_number = w.week_number) AND (r.event = w.event))))))
        )
 SELECT s.gymnast_id,
    s.season_year,
    s.week_number,
    s.event,
    s.score,
    s.meet_date,
    s.location
   FROM s
UNION ALL
 SELECT s.gymnast_id,
    s.season_year,
    s.week_number,
    'aa'::text AS event,
    sum(s.score) AS score,
    s.meet_date,
    min(s.location) AS location
   FROM s
  GROUP BY s.gymnast_id, s.season_year, s.week_number, s.meet_date
 HAVING (count(*) = 4);
CREATE VIEW public.gymnast_event_season_metrics WITH (security_invoker='true') AS
 SELECT gymnast_id,
    event,
    season_year,
    round(avg(score), 3) AS average_score,
    round((percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((score)::double precision)))::numeric, 3) AS median_score,
    (array_agg(score ORDER BY week_number DESC, meet_date DESC NULLS LAST))[1] AS most_recent_score,
    max(week_number) AS most_recent_week,
    max(score) AS high_score,
    count(*) AS meet_count,
    count(*) FILTER (WHERE (location = 'home'::text)) AS home_count,
    count(*) FILTER (WHERE (location = 'away'::text)) AS away_count,
        CASE
            WHEN ((count(*) FILTER (WHERE (location = 'home'::text)) >= 3) AND (count(*) FILTER (WHERE (location = 'away'::text)) >= 3)) THEN round(( SELECT ((sum(x.x) - max(x.x)) / (5)::numeric)
               FROM unnest(((array_agg(s.score ORDER BY s.score DESC) FILTER (WHERE (s.location = 'home'::text)))[1:3] || (array_agg(s.score ORDER BY s.score DESC) FILTER (WHERE (s.location = 'away'::text)))[1:3])) x(x)), 3)
            ELSE NULL::numeric
        END AS nqs,
    round(avg(score) FILTER (WHERE (location = 'home'::text)), 3) AS avg_home_score,
    round(avg(score) FILTER (WHERE (location = 'away'::text)), 3) AS avg_away_score,
    round(( SELECT avg(x.x) AS avg
           FROM unnest((array_agg(s.score ORDER BY s.week_number DESC, s.meet_date DESC NULLS LAST))[1:3]) x(x)), 3) AS rolling3_score
   FROM public.gymnast_event_scores_all s
  GROUP BY gymnast_id, event, season_year;
CREATE TABLE public.gymnast_injury_reports (
    id bigint NOT NULL,
    gymnast_id bigint NOT NULL,
    source text NOT NULL,
    timeline text NOT NULL,
    notes text NOT NULL,
    reported_on date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cleared_at timestamp with time zone,
    CONSTRAINT gymnast_injury_reports_source_check CHECK ((source = ANY (ARRAY['college_gym_news'::text, 'community_sheet'::text]))),
    CONSTRAINT gymnast_injury_reports_timeline_check CHECK ((timeline = ANY (ARRAY['long_term'::text, 'short_term'::text, 'unknown'::text, 'left_team'::text])))
);
ALTER TABLE public.gymnast_injury_reports ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.gymnast_injury_reports_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.gymnasts (
    id bigint NOT NULL,
    ncaa_team_id bigint NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    class_year text,
    competes_vault boolean DEFAULT false NOT NULL,
    competes_bars boolean DEFAULT false NOT NULL,
    competes_beam boolean DEFAULT false NOT NULL,
    competes_floor boolean DEFAULT false NOT NULL,
    is_all_around boolean DEFAULT false NOT NULL,
    season_average numeric(5,3),
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    vault_avg numeric(5,3),
    bars_avg numeric(5,3),
    beam_avg numeric(5,3),
    floor_avg numeric(5,3),
    vault_nqs numeric(5,3),
    bars_nqs numeric(5,3),
    beam_nqs numeric(5,3),
    floor_nqs numeric(5,3),
    aa_nqs numeric(5,3),
    injury_status text DEFAULT 'healthy'::text NOT NULL,
    injury_note text,
    roster_season integer,
    CONSTRAINT gymnasts_injury_status_check CHECK ((injury_status = ANY (ARRAY['healthy'::text, 'short_term'::text, 'long_term'::text])))
);
CREATE TABLE public.ncaa_meet_teams (
    meet_id bigint NOT NULL,
    ncaa_team_id bigint NOT NULL
);
CREATE TABLE public.ncaa_meets (
    id bigint NOT NULL,
    season_year integer NOT NULL,
    meet_date date NOT NULL,
    meet_time text,
    name text,
    venue text,
    host_team_id bigint,
    source_url text,
    external_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    week_number integer
);
CREATE TABLE public.ncaa_teams (
    id bigint NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    short_name text NOT NULL,
    conference text,
    primary_color text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    division text,
    logo_url text,
    CONSTRAINT ncaa_teams_division_check CHECK ((division = ANY (ARRAY['Div I'::text, 'Div II'::text, 'Div III'::text])))
);
CREATE VIEW public.gymnast_meet_schedule WITH (security_invoker='true') AS
 SELECT g.id AS gymnast_id,
    m.season_year,
    m.week_number,
    m.meet_date,
    m.meet_time,
    COALESCE(m.name, ( SELECT string_agg(t.short_name, ', '::text ORDER BY t.short_name) AS string_agg
           FROM (public.ncaa_meet_teams o
             JOIN public.ncaa_teams t ON ((t.id = o.ncaa_team_id)))
          WHERE ((o.meet_id = m.id) AND (o.ncaa_team_id <> mt.ncaa_team_id)))) AS opponent,
        CASE
            WHEN (m.host_team_id = mt.ncaa_team_id) THEN 'home'::text
            ELSE 'away'::text
        END AS location,
        CASE ( SELECT count(*) AS count
               FROM public.ncaa_meet_teams c
              WHERE (c.meet_id = m.id))
            WHEN 2 THEN 'dual'::text
            WHEN 3 THEN 'tri'::text
            WHEN 4 THEN 'quad'::text
            ELSE NULL::text
        END AS meet_format,
    m.id AS meet_id
   FROM ((public.ncaa_meets m
     JOIN public.ncaa_meet_teams mt ON ((mt.meet_id = m.id)))
     JOIN public.gymnasts g ON (((g.ncaa_team_id = mt.ncaa_team_id) AND g.active)));
ALTER TABLE public.gymnasts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.gymnasts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.injury_reason_hidden (
    gymnast_id bigint NOT NULL
);
CREATE TABLE public.league_discord (
    league_id bigint NOT NULL,
    status text DEFAULT 'posting'::text NOT NULL,
    test boolean DEFAULT false NOT NULL,
    pitch text DEFAULT ''::text NOT NULL,
    time_commitment text DEFAULT 'Normal'::text NOT NULL,
    beginners boolean DEFAULT false NOT NULL,
    guild_id text,
    post_channel_id text,
    post_message_id text,
    channel_id text,
    given_access text[] DEFAULT '{}'::text[] NOT NULL,
    busy_since timestamp with time zone,
    posted_at timestamp with time zone,
    CONSTRAINT league_discord_status_check CHECK ((status = ANY (ARRAY['posting'::text, 'open'::text, 'closed'::text]))),
    CONSTRAINT league_discord_time_commitment_check CHECK ((time_commitment = ANY (ARRAY['Low'::text, 'Normal'::text, 'High'::text])))
);
CREATE TABLE public.league_discord_posts (
    id bigint NOT NULL,
    host_id uuid NOT NULL,
    league_id bigint NOT NULL,
    test boolean NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.league_discord_posts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.league_discord_posts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.league_members (
    id bigint NOT NULL,
    league_id bigint NOT NULL,
    user_id uuid NOT NULL,
    team_name text NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    team_color_1 text,
    team_color_2 text,
    draft_position integer,
    is_playing boolean DEFAULT true NOT NULL
);
ALTER TABLE public.league_members ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.league_members_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.league_scoring_periods (
    league_id bigint NOT NULL,
    season_year integer NOT NULL,
    from_week integer NOT NULL,
    up_count integer NOT NULL,
    count_score integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT league_scoring_periods_from_week_check CHECK ((from_week >= 1))
);
CREATE TABLE public.league_transaction_items (
    id bigint NOT NULL,
    transaction_id bigint NOT NULL,
    league_member_id bigint,
    team_name text NOT NULL,
    gymnast_id bigint NOT NULL,
    action text NOT NULL,
    CONSTRAINT league_transaction_items_action_check CHECK ((action = ANY (ARRAY['add'::text, 'drop'::text])))
);
ALTER TABLE public.league_transaction_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.league_transaction_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.league_transactions (
    id bigint NOT NULL,
    league_id bigint NOT NULL,
    kind text NOT NULL,
    actor_id uuid,
    note text,
    waiver_run_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT league_transactions_kind_check CHECK ((kind = ANY (ARRAY['add'::text, 'drop'::text, 'waiver'::text, 'trade'::text, 'commissioner'::text, 'autodraft'::text])))
);
ALTER TABLE public.league_transactions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.league_transactions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.leagues (
    id bigint NOT NULL,
    name text NOT NULL,
    join_code text NOT NULL,
    commissioner_id uuid NOT NULL,
    roster_size integer DEFAULT 20 NOT NULL,
    up_count integer DEFAULT 10 NOT NULL,
    count_score integer DEFAULT 5 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    injury_trades_allowed boolean DEFAULT true NOT NULL,
    injury_trade_timing text DEFAULT 'as_it_happens'::text NOT NULL,
    late_roster_adds boolean DEFAULT false NOT NULL,
    manual_injury_trades boolean DEFAULT false NOT NULL,
    season_ending_only boolean DEFAULT false NOT NULL,
    regular_season_trades boolean DEFAULT false NOT NULL,
    other_trade_rules text,
    theme_text text,
    draft_style text DEFAULT 'previously_drafted'::text NOT NULL,
    draft_order text,
    autodraft_start_at timestamp with time zone,
    trade_mode text DEFAULT 'waiver'::text NOT NULL,
    waiver_process_day text DEFAULT 'wed_2359'::text,
    waiver_priority text DEFAULT 'reverse_snake'::text,
    league_icon text DEFAULT 'star'::text NOT NULL,
    autodraft_completed_at timestamp with time zone,
    settings_updated_at timestamp with time zone,
    waiver_schedule_set_at timestamp with time zone,
    random_draft_order boolean DEFAULT false NOT NULL,
    max_teams integer,
    CONSTRAINT count_score_bounds CHECK (((count_score >= 1) AND (count_score <= up_count))),
    CONSTRAINT injury_trade_timing_valid CHECK ((injury_trade_timing = ANY (ARRAY['as_it_happens'::text, 'draft'::text]))),
    CONSTRAINT leagues_draft_order_check CHECK ((draft_order = ANY (ARRAY['snake'::text, 'rotating'::text, 'fixed'::text]))),
    CONSTRAINT leagues_draft_style_check CHECK ((draft_style = ANY (ARRAY['previously_drafted'::text, 'autodraft'::text, 'live'::text]))),
    CONSTRAINT leagues_league_icon_check CHECK ((league_icon = ANY (ARRAY['books'::text, 'butterfly'::text, 'coins'::text, 'confetti'::text, 'crown'::text, 'dice-three'::text, 'exam'::text, 'evergreen-tree'::text, 'fast-forward'::text, 'fire'::text, 'gift'::text, 'globe'::text, 'graduation-cap'::text, 'hand-peace'::text, 'magic-wand'::text, 'medal'::text, 'moon-stars'::text, 'music-notes'::text, 'palette'::text, 'paw-print'::text, 'shooting-star'::text, 'snowflake'::text, 'sparkle'::text, 'star'::text, 'student'::text, 'trophy'::text, 'unicorn'::text, 'yin-yang'::text]))),
    CONSTRAINT leagues_max_teams_check CHECK (((max_teams >= 2) AND (max_teams <= 50))),
    CONSTRAINT leagues_trade_mode_check CHECK ((trade_mode = ANY (ARRAY['no_trades'::text, 'waiver'::text, 'none'::text]))),
    CONSTRAINT leagues_waiver_priority_check CHECK ((waiver_priority = ANY (ARRAY['reverse_snake'::text, 'reverse_rotating'::text, 'reverse_fixed'::text]))),
    CONSTRAINT roster_size_bounds CHECK (((roster_size >= 5) AND (roster_size <= 50))),
    CONSTRAINT up_count_bounds CHECK (((up_count >= 1) AND (up_count <= roster_size)))
);
ALTER TABLE public.leagues ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.leagues_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.lineup_selections (
    id bigint NOT NULL,
    league_member_id bigint NOT NULL,
    league_id bigint NOT NULL,
    gymnast_id bigint NOT NULL,
    event text NOT NULL,
    season_year integer NOT NULL,
    week_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lineup_selections_event_check CHECK ((event = ANY (ARRAY['vault'::text, 'bars'::text, 'beam'::text, 'floor'::text])))
);
ALTER TABLE public.lineup_selections ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.lineup_selections_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.live_draft_picks (
    league_id bigint NOT NULL,
    n integer NOT NULL,
    league_member_id bigint,
    gymnast_id bigint,
    auto boolean DEFAULT false NOT NULL,
    timed_out boolean DEFAULT false NOT NULL,
    picked_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.live_draft_seats (
    league_member_id bigint NOT NULL,
    autopick boolean DEFAULT false NOT NULL,
    missed integer DEFAULT 0 NOT NULL,
    seen_at timestamp with time zone
);
CREATE TABLE public.membership_settings (
    id integer DEFAULT 1 NOT NULL,
    live_mode text DEFAULT 'off'::text NOT NULL,
    test_mode text DEFAULT 'off'::text NOT NULL,
    recheck interval DEFAULT '06:00:00'::interval NOT NULL,
    CONSTRAINT membership_settings_id_check CHECK ((id = 1)),
    CONSTRAINT membership_settings_live_mode_check CHECK ((live_mode = ANY (ARRAY['off'::text, 'watch'::text, 'on'::text]))),
    CONSTRAINT membership_settings_test_mode_check CHECK ((test_mode = ANY (ARRAY['off'::text, 'watch'::text, 'on'::text])))
);
ALTER TABLE public.ncaa_meets ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ncaa_meets_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.ncaa_team_aliases (
    alias text NOT NULL,
    ncaa_team_id bigint NOT NULL
);
ALTER TABLE public.ncaa_teams ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ncaa_teams_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.profiles (
    id uuid NOT NULL,
    display_name text NOT NULL,
    role text DEFAULT 'player'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE VIEW public.public_profiles AS
 SELECT id,
    display_name
   FROM public.profiles;
CREATE TABLE public.qa_accounts (
    user_id uuid NOT NULL
);
CREATE TABLE public.qa_time_travel (
    user_id uuid NOT NULL,
    offset_interval interval NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.roster_gymnasts (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    league_id bigint NOT NULL,
    league_member_id bigint NOT NULL,
    gymnast_id bigint NOT NULL,
    sort_order integer
);
ALTER TABLE public.roster_gymnasts ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.roster_gymnasts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.score_import_batches (
    id bigint NOT NULL,
    uploaded_by uuid,
    filename text NOT NULL,
    season_year integer NOT NULL,
    row_count integer DEFAULT 0 NOT NULL,
    inserted_count integer DEFAULT 0 NOT NULL,
    flagged_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.score_import_batches ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.score_import_batches_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.score_import_flagged_rows (
    id bigint NOT NULL,
    batch_id bigint NOT NULL,
    row_number integer NOT NULL,
    meet_date date NOT NULL,
    gymnast_name text NOT NULL,
    gymnast_school text NOT NULL,
    event text NOT NULL,
    score numeric(5,3) NOT NULL,
    meet_name text,
    opponent text,
    reason text NOT NULL,
    matched_gymnast_id bigint,
    status text DEFAULT 'pending'::text NOT NULL,
    resolved_gymnast_id bigint,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    location text,
    CONSTRAINT score_import_flagged_rows_event_check CHECK ((event = ANY (ARRAY['vault'::text, 'bars'::text, 'beam'::text, 'floor'::text]))),
    CONSTRAINT score_import_flagged_rows_location_check CHECK ((location = ANY (ARRAY['home'::text, 'away'::text]))),
    CONSTRAINT score_import_flagged_rows_reason_check CHECK ((reason = ANY (ARRAY['no_gymnast_match'::text, 'possible_duplicate'::text]))),
    CONSTRAINT score_import_flagged_rows_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);
ALTER TABLE public.score_import_flagged_rows ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.score_import_flagged_rows_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
ALTER TABLE public.scores ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.scores_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE VIEW public.team_week_event_results AS
 WITH picks AS (
         SELECT ls.league_id,
            ls.league_member_id,
            ls.season_year,
            ls.week_number,
            ls.event,
            ls.gymnast_id,
            s.score,
            r_1.count_score
           FROM ((public.lineup_selections ls
             CROSS JOIN LATERAL public.league_rules_for_week(ls.league_id, ls.season_year, ls.week_number) r_1(up_count, count_score))
             LEFT JOIN public.gymnast_event_week_scores s ON (((s.gymnast_id = ls.gymnast_id) AND (s.season_year = ls.season_year) AND (s.week_number = ls.week_number) AND (s.event = ls.event))))
          WHERE ((ls.week_number >= 1) AND (((( SELECT public.app_now() AS app_now) >= public.lineup_lock_at(ls.season_year, ls.week_number)) AND ((now() >= public.lineup_lock_at(ls.season_year, ls.week_number)) OR ( SELECT public.is_admin() AS is_admin) OR public.is_qa_league(ls.league_id))) OR (EXISTS ( SELECT 1
                   FROM public.league_members m
                  WHERE ((m.id = ls.league_member_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))))
        )
 SELECT league_id,
    league_member_id,
    season_year,
    week_number,
    event,
    gymnast_id,
    score,
    rank_in_event,
    ((score IS NOT NULL) AND (rank_in_event <= count_score)) AS counted
   FROM ( SELECT p.league_id,
            p.league_member_id,
            p.season_year,
            p.week_number,
            p.event,
            p.gymnast_id,
            p.score,
            p.count_score,
            row_number() OVER (PARTITION BY p.league_id, p.league_member_id, p.season_year, p.week_number, p.event ORDER BY p.score DESC NULLS LAST, p.gymnast_id) AS rank_in_event
           FROM picks p) r;
CREATE VIEW public.team_week_scores AS
 SELECT league_id,
    league_member_id,
    season_year,
    week_number,
    (COALESCE(sum(score) FILTER (WHERE counted), (0)::numeric))::numeric(7,3) AS total,
    (COALESCE(sum(score) FILTER (WHERE (counted AND (event = 'vault'::text))), (0)::numeric))::numeric(7,3) AS vault_total,
    (COALESCE(sum(score) FILTER (WHERE (counted AND (event = 'bars'::text))), (0)::numeric))::numeric(7,3) AS bars_total,
    (COALESCE(sum(score) FILTER (WHERE (counted AND (event = 'beam'::text))), (0)::numeric))::numeric(7,3) AS beam_total,
    (COALESCE(sum(score) FILTER (WHERE (counted AND (event = 'floor'::text))), (0)::numeric))::numeric(7,3) AS floor_total,
    (COALESCE(sum(score) FILTER (WHERE ((NOT counted) AND (score IS NOT NULL))), (0)::numeric))::numeric(7,3) AS dropped_total,
    count(*) FILTER (WHERE counted) AS counted_count,
    count(*) FILTER (WHERE (score IS NOT NULL)) AS scored_count,
    count(*) AS selection_count
   FROM public.team_week_event_results
  GROUP BY league_id, league_member_id, season_year, week_number;
CREATE TABLE public.trade_requests (
    id bigint NOT NULL,
    league_id bigint NOT NULL,
    league_member_id bigint NOT NULL,
    drop_ids bigint[] DEFAULT '{}'::bigint[] NOT NULL,
    add_ids bigint[] DEFAULT '{}'::bigint[] NOT NULL,
    reason text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    result_note text,
    transaction_id bigint,
    decided_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT trade_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text, 'cancelled'::text, 'failed'::text])))
);
ALTER TABLE public.trade_requests ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trade_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.waiver_claims (
    id bigint NOT NULL,
    league_id bigint NOT NULL,
    league_member_id bigint NOT NULL,
    add_gymnast_id bigint NOT NULL,
    drop_gymnast_id bigint,
    rank integer DEFAULT 1 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    result_note text,
    run_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT waiver_claims_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'won'::text, 'lost'::text, 'invalid'::text, 'cancelled'::text])))
);
ALTER TABLE public.waiver_claims ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.waiver_claims_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.waiver_runs (
    id bigint NOT NULL,
    league_id bigint NOT NULL,
    scheduled_for timestamp with time zone,
    request_id uuid,
    triggered_by uuid,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    awarded integer DEFAULT 0 NOT NULL,
    failed integer DEFAULT 0 NOT NULL,
    log jsonb DEFAULT '[]'::jsonb NOT NULL
);
ALTER TABLE public.waiver_runs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.waiver_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
ALTER TABLE ONLY public.discord_membership
    ADD CONSTRAINT discord_membership_pkey PRIMARY KEY (user_id);
ALTER TABLE ONLY public.draft_list_entries
    ADD CONSTRAINT draft_list_entries_pkey PRIMARY KEY (league_member_id, gymnast_id);
ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.gymnast_club_highs
    ADD CONSTRAINT gymnast_club_highs_pkey PRIMARY KEY (gymnast_id);
ALTER TABLE ONLY public.gymnast_injury_reports
    ADD CONSTRAINT gymnast_injury_reports_gymnast_id_source_reported_on_key UNIQUE (gymnast_id, source, reported_on);
ALTER TABLE ONLY public.gymnast_injury_reports
    ADD CONSTRAINT gymnast_injury_reports_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.gymnasts
    ADD CONSTRAINT gymnasts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.injury_reason_hidden
    ADD CONSTRAINT injury_reason_hidden_pkey PRIMARY KEY (gymnast_id);
ALTER TABLE ONLY public.league_discord
    ADD CONSTRAINT league_discord_pkey PRIMARY KEY (league_id);
ALTER TABLE ONLY public.league_discord_posts
    ADD CONSTRAINT league_discord_posts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.league_members
    ADD CONSTRAINT league_members_league_id_team_name_key UNIQUE (league_id, team_name);
ALTER TABLE ONLY public.league_members
    ADD CONSTRAINT league_members_league_id_user_id_key UNIQUE (league_id, user_id);
ALTER TABLE ONLY public.league_members
    ADD CONSTRAINT league_members_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.league_scoring_periods
    ADD CONSTRAINT league_scoring_periods_pkey PRIMARY KEY (league_id, season_year, from_week);
ALTER TABLE public.leagues
    ADD CONSTRAINT league_text_length CHECK (((length(name) <= 150) AND (length(theme_text) <= 2000) AND (length(other_trade_rules) <= 5000) AND (length(join_code) <= 20))) NOT VALID;
ALTER TABLE ONLY public.league_transaction_items
    ADD CONSTRAINT league_transaction_items_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.league_transactions
    ADD CONSTRAINT league_transactions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.leagues
    ADD CONSTRAINT leagues_join_code_key UNIQUE (join_code);
ALTER TABLE ONLY public.leagues
    ADD CONSTRAINT leagues_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.lineup_selections
    ADD CONSTRAINT lineup_selections_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.live_draft_picks
    ADD CONSTRAINT live_draft_picks_league_id_gymnast_id_key UNIQUE (league_id, gymnast_id);
ALTER TABLE ONLY public.live_draft_picks
    ADD CONSTRAINT live_draft_picks_pkey PRIMARY KEY (league_id, n);
ALTER TABLE ONLY public.live_draft_seats
    ADD CONSTRAINT live_draft_seats_pkey PRIMARY KEY (league_member_id);
ALTER TABLE ONLY public.live_drafts
    ADD CONSTRAINT live_drafts_pkey PRIMARY KEY (league_id);
ALTER TABLE ONLY public.membership_settings
    ADD CONSTRAINT membership_settings_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ncaa_meet_teams
    ADD CONSTRAINT ncaa_meet_teams_pkey PRIMARY KEY (meet_id, ncaa_team_id);
ALTER TABLE ONLY public.ncaa_meets
    ADD CONSTRAINT ncaa_meets_external_id_key UNIQUE (external_id);
ALTER TABLE ONLY public.ncaa_meets
    ADD CONSTRAINT ncaa_meets_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ncaa_team_aliases
    ADD CONSTRAINT ncaa_team_aliases_pkey PRIMARY KEY (alias);
ALTER TABLE ONLY public.ncaa_teams
    ADD CONSTRAINT ncaa_teams_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ncaa_teams
    ADD CONSTRAINT ncaa_teams_slug_key UNIQUE (slug);
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.qa_accounts
    ADD CONSTRAINT qa_accounts_pkey PRIMARY KEY (user_id);
ALTER TABLE ONLY public.qa_time_travel
    ADD CONSTRAINT qa_time_travel_pkey PRIMARY KEY (user_id);
ALTER TABLE ONLY public.roster_gymnasts
    ADD CONSTRAINT roster_gymnasts_league_id_gymnast_id_key UNIQUE (league_id, gymnast_id);
ALTER TABLE ONLY public.roster_gymnasts
    ADD CONSTRAINT roster_gymnasts_league_member_id_gymnast_id_key UNIQUE (league_member_id, gymnast_id);
ALTER TABLE ONLY public.roster_gymnasts
    ADD CONSTRAINT roster_gymnasts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sample_scores
    ADD CONSTRAINT sample_scores_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.score_import_batches
    ADD CONSTRAINT score_import_batches_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.score_import_flagged_rows
    ADD CONSTRAINT score_import_flagged_rows_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.scores
    ADD CONSTRAINT scores_pkey PRIMARY KEY (id);
ALTER TABLE public.league_members
    ADD CONSTRAINT team_colors_are_colors CHECK (((team_color_1 ~ '^(#[0-9A-Fa-f]{6})?$'::text) AND (team_color_2 ~ '^(#[0-9A-Fa-f]{6})?$'::text))) NOT VALID;
ALTER TABLE public.league_members
    ADD CONSTRAINT team_name_length CHECK ((length(team_name) <= 100)) NOT VALID;
ALTER TABLE ONLY public.trade_requests
    ADD CONSTRAINT trade_requests_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.waiver_claims
    ADD CONSTRAINT waiver_claims_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.waiver_runs
    ADD CONSTRAINT waiver_runs_league_id_scheduled_for_key UNIQUE (league_id, scheduled_for);
ALTER TABLE ONLY public.waiver_runs
    ADD CONSTRAINT waiver_runs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.waiver_runs
    ADD CONSTRAINT waiver_runs_request_id_key UNIQUE (request_id);
CREATE INDEX idx_feedback_created_at ON public.feedback USING btree (created_at);
CREATE INDEX idx_gymnasts_last_name ON public.gymnasts USING btree (last_name);
CREATE INDEX idx_gymnasts_ncaa_team_id ON public.gymnasts USING btree (ncaa_team_id);
CREATE INDEX idx_league_members_league_id ON public.league_members USING btree (league_id);
CREATE INDEX idx_league_members_user_id ON public.league_members USING btree (user_id);
CREATE INDEX idx_leagues_join_code ON public.leagues USING btree (join_code);
CREATE INDEX idx_lineup_selections_league_id ON public.lineup_selections USING btree (league_id);
CREATE INDEX idx_lineup_selections_league_member_id ON public.lineup_selections USING btree (league_member_id);
CREATE INDEX idx_ncaa_meet_teams_team ON public.ncaa_meet_teams USING btree (ncaa_team_id);
CREATE INDEX idx_ncaa_meets_season_week ON public.ncaa_meets USING btree (season_year, week_number);
CREATE INDEX idx_roster_gymnasts_gymnast_id ON public.roster_gymnasts USING btree (gymnast_id);
CREATE INDEX idx_roster_gymnasts_league_id ON public.roster_gymnasts USING btree (league_id);
CREATE INDEX idx_roster_gymnasts_league_member_id ON public.roster_gymnasts USING btree (league_member_id);
CREATE INDEX idx_score_import_flagged_rows_batch_id ON public.score_import_flagged_rows USING btree (batch_id);
CREATE INDEX idx_score_import_flagged_rows_status ON public.score_import_flagged_rows USING btree (status);
CREATE INDEX idx_scores_gymnast_id ON public.scores USING btree (gymnast_id);
CREATE INDEX idx_scores_import_batch_id ON public.scores USING btree (import_batch_id);
CREATE INDEX league_discord_posts_host ON public.league_discord_posts USING btree (host_id, at);
CREATE INDEX league_transaction_items_tx ON public.league_transaction_items USING btree (transaction_id);
CREATE INDEX league_transactions_league ON public.league_transactions USING btree (league_id, created_at DESC);
CREATE INDEX lineup_selections_league_week ON public.lineup_selections USING btree (league_id, season_year, week_number);
CREATE UNIQUE INDEX lineup_selections_unique_pick ON public.lineup_selections USING btree (league_member_id, season_year, week_number, gymnast_id, event);
CREATE INDEX live_draft_picks_gymnast ON public.live_draft_picks USING btree (gymnast_id);
CREATE INDEX live_draft_picks_member ON public.live_draft_picks USING btree (league_member_id);
CREATE INDEX live_drafts_due ON public.live_drafts USING btree (auto_at) WHERE ((phase = 'live'::text) AND (auto_at IS NOT NULL));
CREATE INDEX sample_scores_week_lookup ON public.sample_scores USING btree (season_year, week_number, gymnast_id, event);
CREATE INDEX scores_week_lookup ON public.scores USING btree (season_year, week_number, gymnast_id, event);
CREATE INDEX trade_requests_league ON public.trade_requests USING btree (league_id, status);
CREATE INDEX trade_requests_member ON public.trade_requests USING btree (league_member_id, status);
CREATE UNIQUE INDEX uq_lineup_selections_slot ON public.lineup_selections USING btree (league_member_id, gymnast_id, event, season_year, week_number);
CREATE UNIQUE INDEX uq_scores_gymnast_event_meet_date ON public.scores USING btree (gymnast_id, event, meet_date) WHERE (meet_date IS NOT NULL);
CREATE UNIQUE INDEX waiver_claims_one_pending_pair ON public.waiver_claims USING btree (league_member_id, add_gymnast_id, COALESCE(drop_gymnast_id, (0)::bigint)) WHERE (status = 'pending'::text);
CREATE INDEX waiver_claims_pending ON public.waiver_claims USING btree (league_id, status, league_member_id, rank);
CREATE TRIGGER gymnasts_uncommitted_not_in_pool BEFORE INSERT OR UPDATE OF ncaa_team_id, active ON public.gymnasts FOR EACH ROW EXECUTE FUNCTION public.uncommitted_not_in_pool();
CREATE TRIGGER league_members_is_playing BEFORE INSERT OR UPDATE ON public.league_members FOR EACH ROW EXECUTE FUNCTION public.guard_member_is_playing();
CREATE TRIGGER league_members_live_draft BEFORE INSERT OR DELETE ON public.league_members FOR EACH ROW EXECUTE FUNCTION public.guard_live_draft_members();
CREATE TRIGGER leagues_live_draft_size BEFORE UPDATE OF roster_size ON public.leagues FOR EACH ROW WHEN ((new.roster_size IS DISTINCT FROM old.roster_size)) EXECUTE FUNCTION public.guard_live_draft_size();
CREATE TRIGGER leagues_stamp_waiver_schedule BEFORE INSERT OR UPDATE ON public.leagues FOR EACH ROW EXECUTE FUNCTION public.stamp_waiver_schedule();
CREATE TRIGGER limit_feedback BEFORE INSERT ON public.feedback FOR EACH ROW EXECUTE FUNCTION public.limit_feedback();
CREATE TRIGGER lineup_selections_up_cap BEFORE INSERT ON public.lineup_selections FOR EACH ROW EXECUTE FUNCTION public.enforce_lineup_up_cap();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.draft_list_entries FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.league_members FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.leagues FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.lineup_selections FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.roster_gymnasts FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.trade_requests FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER members_only_guard BEFORE INSERT OR DELETE OR UPDATE ON public.waiver_claims FOR EACH STATEMENT EXECUTE FUNCTION public.members_only_guard();
CREATE TRIGGER roster_gymnasts_cleanup_lineups AFTER DELETE ON public.roster_gymnasts FOR EACH ROW EXECUTE FUNCTION public.cleanup_lineups_on_roster_delete();
CREATE TRIGGER roster_gymnasts_identity BEFORE UPDATE ON public.roster_gymnasts FOR EACH ROW EXECUTE FUNCTION public.guard_roster_row_identity();
CREATE TRIGGER roster_gymnasts_live_draft BEFORE INSERT OR DELETE ON public.roster_gymnasts FOR EACH ROW EXECUTE FUNCTION public.guard_live_draft_rosters();
CREATE TRIGGER roster_gymnasts_log AFTER INSERT OR DELETE ON public.roster_gymnasts FOR EACH ROW EXECUTE FUNCTION public.log_roster_change();
CREATE TRIGGER roster_gymnasts_rules BEFORE INSERT OR DELETE ON public.roster_gymnasts FOR EACH ROW EXECUTE FUNCTION public.enforce_roster_rules();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.draft_list_entries FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.league_members FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.league_transactions FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.leagues FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.lineup_selections FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.live_draft_picks FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.live_draft_seats FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.live_drafts FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.roster_gymnasts FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.trade_requests FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.waiver_claims FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER test_date_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.waiver_runs FOR EACH ROW EXECUTE FUNCTION public.test_date_write_guard();
CREATE TRIGGER waiver_claims_validate BEFORE INSERT OR UPDATE ON public.waiver_claims FOR EACH ROW EXECUTE FUNCTION public.validate_waiver_claim();
CREATE TRIGGER zz_league_max_teams BEFORE INSERT OR UPDATE OF league_id, is_playing ON public.league_members FOR EACH ROW EXECUTE FUNCTION public.guard_league_max_teams();
ALTER TABLE ONLY public.discord_membership
    ADD CONSTRAINT discord_membership_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.draft_list_entries
    ADD CONSTRAINT draft_list_entries_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.draft_list_entries
    ADD CONSTRAINT draft_list_entries_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.gymnast_club_highs
    ADD CONSTRAINT gymnast_club_highs_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.gymnast_injury_reports
    ADD CONSTRAINT gymnast_injury_reports_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id);
ALTER TABLE ONLY public.gymnasts
    ADD CONSTRAINT gymnasts_ncaa_team_id_fkey FOREIGN KEY (ncaa_team_id) REFERENCES public.ncaa_teams(id);
ALTER TABLE ONLY public.injury_reason_hidden
    ADD CONSTRAINT injury_reason_hidden_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id);
ALTER TABLE ONLY public.league_discord
    ADD CONSTRAINT league_discord_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.league_members
    ADD CONSTRAINT league_members_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.league_members
    ADD CONSTRAINT league_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.league_scoring_periods
    ADD CONSTRAINT league_scoring_periods_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.league_transaction_items
    ADD CONSTRAINT league_transaction_items_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.league_transaction_items
    ADD CONSTRAINT league_transaction_items_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.league_transaction_items
    ADD CONSTRAINT league_transaction_items_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.league_transactions(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.league_transactions
    ADD CONSTRAINT league_transactions_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.league_transactions
    ADD CONSTRAINT league_transactions_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.leagues
    ADD CONSTRAINT leagues_commissioner_id_fkey FOREIGN KEY (commissioner_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.lineup_selections
    ADD CONSTRAINT lineup_selections_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.lineup_selections
    ADD CONSTRAINT lineup_selections_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.lineup_selections
    ADD CONSTRAINT lineup_selections_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.live_draft_picks
    ADD CONSTRAINT live_draft_picks_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.live_draft_picks
    ADD CONSTRAINT live_draft_picks_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.live_drafts(league_id) ON DELETE CASCADE;
ALTER TABLE ONLY public.live_draft_picks
    ADD CONSTRAINT live_draft_picks_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.live_draft_seats
    ADD CONSTRAINT live_draft_seats_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.live_drafts
    ADD CONSTRAINT live_drafts_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.live_drafts
    ADD CONSTRAINT live_drafts_tx_id_fkey FOREIGN KEY (tx_id) REFERENCES public.league_transactions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.ncaa_meet_teams
    ADD CONSTRAINT ncaa_meet_teams_meet_id_fkey FOREIGN KEY (meet_id) REFERENCES public.ncaa_meets(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.ncaa_meet_teams
    ADD CONSTRAINT ncaa_meet_teams_ncaa_team_id_fkey FOREIGN KEY (ncaa_team_id) REFERENCES public.ncaa_teams(id);
ALTER TABLE ONLY public.ncaa_meets
    ADD CONSTRAINT ncaa_meets_host_team_id_fkey FOREIGN KEY (host_team_id) REFERENCES public.ncaa_teams(id);
ALTER TABLE ONLY public.ncaa_team_aliases
    ADD CONSTRAINT ncaa_team_aliases_ncaa_team_id_fkey FOREIGN KEY (ncaa_team_id) REFERENCES public.ncaa_teams(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.qa_accounts
    ADD CONSTRAINT qa_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.qa_time_travel
    ADD CONSTRAINT qa_time_travel_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.roster_gymnasts
    ADD CONSTRAINT roster_gymnasts_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.roster_gymnasts
    ADD CONSTRAINT roster_gymnasts_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.roster_gymnasts
    ADD CONSTRAINT roster_gymnasts_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.score_import_batches
    ADD CONSTRAINT score_import_batches_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.score_import_flagged_rows
    ADD CONSTRAINT score_import_flagged_rows_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.score_import_batches(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.score_import_flagged_rows
    ADD CONSTRAINT score_import_flagged_rows_matched_gymnast_id_fkey FOREIGN KEY (matched_gymnast_id) REFERENCES public.gymnasts(id);
ALTER TABLE ONLY public.score_import_flagged_rows
    ADD CONSTRAINT score_import_flagged_rows_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES auth.users(id);
ALTER TABLE ONLY public.score_import_flagged_rows
    ADD CONSTRAINT score_import_flagged_rows_resolved_gymnast_id_fkey FOREIGN KEY (resolved_gymnast_id) REFERENCES public.gymnasts(id);
ALTER TABLE ONLY public.scores
    ADD CONSTRAINT scores_gymnast_id_fkey FOREIGN KEY (gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.scores
    ADD CONSTRAINT scores_import_batch_id_fkey FOREIGN KEY (import_batch_id) REFERENCES public.score_import_batches(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.trade_requests
    ADD CONSTRAINT trade_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.trade_requests
    ADD CONSTRAINT trade_requests_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.trade_requests
    ADD CONSTRAINT trade_requests_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.trade_requests
    ADD CONSTRAINT trade_requests_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.league_transactions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.waiver_claims
    ADD CONSTRAINT waiver_claims_add_gymnast_id_fkey FOREIGN KEY (add_gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.waiver_claims
    ADD CONSTRAINT waiver_claims_drop_gymnast_id_fkey FOREIGN KEY (drop_gymnast_id) REFERENCES public.gymnasts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.waiver_claims
    ADD CONSTRAINT waiver_claims_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.waiver_claims
    ADD CONSTRAINT waiver_claims_league_member_id_fkey FOREIGN KEY (league_member_id) REFERENCES public.league_members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.waiver_claims
    ADD CONSTRAINT waiver_claims_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.waiver_runs(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.waiver_runs
    ADD CONSTRAINT waiver_runs_league_id_fkey FOREIGN KEY (league_id) REFERENCES public.leagues(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.waiver_runs
    ADD CONSTRAINT waiver_runs_triggered_by_fkey FOREIGN KEY (triggered_by) REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE POLICY "Admins can create flagged rows" ON public.score_import_flagged_rows FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can create import batches" ON public.score_import_batches FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can insert scores" ON public.scores FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can read feedback" ON public.feedback FOR SELECT USING (public.is_admin());
CREATE POLICY "Admins can resolve flagged rows" ON public.score_import_flagged_rows FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can update feedback" ON public.feedback FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins can update feedback status" ON public.feedback FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can update gymnasts" ON public.gymnasts FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can update scores" ON public.scores FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can view feedback" ON public.feedback FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can view flagged rows" ON public.score_import_flagged_rows FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins can view import batches" ON public.score_import_batches FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins manage NCAA meet teams" ON public.ncaa_meet_teams USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins manage NCAA meets" ON public.ncaa_meets USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));
CREATE POLICY "Admins manage hidden injury reasons" ON public.injury_reason_hidden TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage injury reports" ON public.gymnast_injury_reports TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Anyone can submit feedback" ON public.feedback FOR INSERT WITH CHECK ((((user_id IS NULL) OR (user_id = auth.uid())) AND (status = 'new'::text) AND (length(message) <= 5000) AND (length(page_path) <= 500)));
CREATE POLICY "Authenticated users can create a league as themselves" ON public.leagues FOR INSERT WITH CHECK ((auth.uid() = commissioner_id));
CREATE POLICY "Club highs are publicly readable" ON public.gymnast_club_highs FOR SELECT USING (true);
CREATE POLICY "Gymnasts are publicly readable" ON public.gymnasts FOR SELECT USING (true);
CREATE POLICY "League members are publicly readable" ON public.league_members FOR SELECT USING (true);
CREATE POLICY "Leagues are publicly readable" ON public.leagues FOR SELECT USING (true);
CREATE POLICY "Lineup selections visible to owner, or to everyone once locked" ON public.lineup_selections FOR SELECT USING ((((public.app_now() >= public.lineup_lock_at(season_year, week_number)) AND ((now() >= public.lineup_lock_at(season_year, week_number)) OR ( SELECT public.is_admin() AS is_admin) OR public.is_qa_league(league_id))) OR (EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = lineup_selections.league_member_id) AND (m.user_id = auth.uid()))))));
CREATE POLICY "NCAA meet teams are publicly readable" ON public.ncaa_meet_teams FOR SELECT USING (true);
CREATE POLICY "NCAA meets are publicly readable" ON public.ncaa_meets FOR SELECT USING (true);
CREATE POLICY "NCAA team aliases are publicly readable" ON public.ncaa_team_aliases FOR SELECT USING (true);
CREATE POLICY "NCAA teams are publicly readable" ON public.ncaa_teams FOR SELECT USING (true);
CREATE POLICY "Own claims are readable" ON public.waiver_claims FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = waiver_claims.league_member_id) AND (m.user_id = auth.uid())))));
CREATE POLICY "Own claims can be filed" ON public.waiver_claims FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = waiver_claims.league_member_id) AND (m.user_id = auth.uid())))));
CREATE POLICY "Own draft list" ON public.draft_list_entries USING ((EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = draft_list_entries.league_member_id) AND (m.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = draft_list_entries.league_member_id) AND (m.user_id = auth.uid())))));
CREATE POLICY "Own pending claims can be deleted" ON public.waiver_claims FOR DELETE USING (((status = 'pending'::text) AND (EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = waiver_claims.league_member_id) AND (m.user_id = auth.uid()))))));
CREATE POLICY "Own pending claims can be edited" ON public.waiver_claims FOR UPDATE USING (((status = 'pending'::text) AND (EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = waiver_claims.league_member_id) AND (m.user_id = auth.uid()))))));
CREATE POLICY "Own time travel is readable" ON public.qa_time_travel FOR SELECT USING ((user_id = auth.uid()));
CREATE POLICY "People in the league can see its Discord details" ON public.league_discord FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.league_id = league_discord.league_id) AND (m.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY "Profiles are readable by their owner" ON public.profiles FOR SELECT USING ((auth.uid() = id));
CREATE POLICY "Requester and commissioner can read" ON public.trade_requests FOR SELECT USING (((EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = trade_requests.league_member_id) AND (m.user_id = auth.uid())))) OR public.is_commissioner(league_id)));
CREATE POLICY "Roster gymnasts are publicly readable" ON public.roster_gymnasts FOR SELECT USING (true);
CREATE POLICY "Scores are publicly readable" ON public.scores FOR SELECT USING (true);
CREATE POLICY "Scoring periods are readable" ON public.league_scoring_periods FOR SELECT USING (true);
CREATE POLICY "Transaction items are readable" ON public.league_transaction_items FOR SELECT USING (true);
CREATE POLICY "Transactions are readable" ON public.league_transactions FOR SELECT USING (true);
CREATE POLICY "Users can add gymnasts to their own team roster" ON public.roster_gymnasts FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.league_members
  WHERE ((league_members.id = roster_gymnasts.league_member_id) AND (league_members.user_id = auth.uid())))));
CREATE POLICY "Users can deselect gymnasts from their own team's lineup" ON public.lineup_selections FOR DELETE USING (((public.app_now() < public.lineup_lock_at(season_year, week_number)) AND (EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = lineup_selections.league_member_id) AND (m.user_id = auth.uid()))))));
CREATE POLICY "Users can join a league as themselves" ON public.league_members FOR INSERT WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can leave a league" ON public.league_members FOR DELETE USING ((auth.uid() = user_id));
CREATE POLICY "Users can remove gymnasts from their own team roster" ON public.roster_gymnasts FOR DELETE USING ((EXISTS ( SELECT 1
   FROM public.league_members
  WHERE ((league_members.id = roster_gymnasts.league_member_id) AND (league_members.user_id = auth.uid())))));
CREATE POLICY "Users can reorder their own team roster" ON public.roster_gymnasts FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.league_members
  WHERE ((league_members.id = roster_gymnasts.league_member_id) AND (league_members.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.league_members
  WHERE ((league_members.id = roster_gymnasts.league_member_id) AND (league_members.user_id = auth.uid())))));
CREATE POLICY "Users can select gymnasts for their own team's lineup" ON public.lineup_selections FOR INSERT WITH CHECK (((week_number >= 1) AND (public.app_now() < public.lineup_lock_at(season_year, week_number)) AND (EXISTS ( SELECT 1
   FROM public.league_members m
  WHERE ((m.id = lineup_selections.league_member_id) AND (m.user_id = auth.uid()) AND (m.league_id = lineup_selections.league_id)))) AND (EXISTS ( SELECT 1
   FROM public.roster_gymnasts r
  WHERE ((r.league_member_id = lineup_selections.league_member_id) AND (r.gymnast_id = lineup_selections.gymnast_id))))));
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE USING ((auth.uid() = id));
CREATE POLICY "Users can update their own team" ON public.league_members FOR UPDATE USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Waiver runs are readable" ON public.waiver_runs FOR SELECT USING (true);
ALTER TABLE public.discord_membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.draft_list_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gymnast_club_highs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gymnast_injury_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gymnasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.injury_reason_hidden ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.league_discord ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.league_discord_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.league_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.league_scoring_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.league_transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.league_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leagues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lineup_selections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_draft_picks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_draft_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ncaa_meet_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ncaa_meets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ncaa_team_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ncaa_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_time_travel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roster_gymnasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sample_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_import_flagged_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION public.admin_delete_meet(p_meet bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_delete_meet(p_meet bigint) TO service_role;
GRANT ALL ON FUNCTION public.admin_delete_meet(p_meet bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_save_meet(p_meet jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_save_meet(p_meet jsonb) TO service_role;
GRANT ALL ON FUNCTION public.admin_save_meet(p_meet jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_set_injury(p_gymnast bigint, p_status text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_set_injury(p_gymnast bigint, p_status text, p_note text) TO service_role;
GRANT ALL ON FUNCTION public.admin_set_injury(p_gymnast bigint, p_status text, p_note text) TO authenticated;
GRANT ALL ON FUNCTION public.app_now() TO service_role;
GRANT ALL ON FUNCTION public.app_now() TO anon;
GRANT ALL ON FUNCTION public.app_now() TO authenticated;
REVOKE ALL ON FUNCTION public.begin_roster_tx(p_league bigint, p_kind text, p_note text, p_run bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.begin_roster_tx(p_league bigint, p_kind text, p_note text, p_run bigint) TO service_role;
GRANT ALL ON FUNCTION public.can_time_travel(p_user uuid) TO service_role;
GRANT ALL ON FUNCTION public.can_time_travel(p_user uuid) TO anon;
GRANT ALL ON FUNCTION public.can_time_travel(p_user uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.cancel_trade_request(p_id bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_trade_request(p_id bigint) TO service_role;
GRANT ALL ON FUNCTION public.cancel_trade_request(p_id bigint) TO authenticated;
GRANT ALL ON FUNCTION public.cleanup_lineups_on_roster_delete() TO service_role;
GRANT ALL ON FUNCTION public.cleanup_lineups_on_roster_delete() TO anon;
GRANT ALL ON FUNCTION public.cleanup_lineups_on_roster_delete() TO authenticated;
REVOKE ALL ON FUNCTION public.commissioner_roster_move(p_league bigint, p_moves jsonb, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.commissioner_roster_move(p_league bigint, p_moves jsonb, p_note text) TO service_role;
GRANT ALL ON FUNCTION public.commissioner_roster_move(p_league bigint, p_moves jsonb, p_note text) TO authenticated;
GRANT ALL ON FUNCTION public.current_lineup_week(p_season integer) TO service_role;
GRANT ALL ON FUNCTION public.current_lineup_week(p_season integer) TO anon;
GRANT ALL ON FUNCTION public.current_lineup_week(p_season integer) TO authenticated;
GRANT ALL ON FUNCTION public.current_season() TO service_role;
GRANT ALL ON FUNCTION public.current_season() TO anon;
GRANT ALL ON FUNCTION public.current_season() TO authenticated;
REVOKE ALL ON FUNCTION public.discord_begin_post(p_league bigint, p_user uuid, p_test boolean, p_pitch text, p_time text, p_beginners boolean, p_max_teams integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.discord_begin_post(p_league bigint, p_user uuid, p_test boolean, p_pitch text, p_time text, p_beginners boolean, p_max_teams integer) TO service_role;
REVOKE ALL ON FUNCTION public.discord_begin_sync(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.discord_begin_sync(p_league bigint) TO service_role;
REVOKE ALL ON FUNCTION public.discord_league_state(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.discord_league_state(p_league bigint) TO service_role;
REVOKE ALL ON FUNCTION public.discord_overdue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.discord_overdue() TO service_role;
REVOKE ALL ON FUNCTION public.discord_save(p_league bigint, p_patch jsonb, p_new_post boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.discord_save(p_league bigint, p_patch jsonb, p_new_post boolean) TO service_role;
REVOKE ALL ON FUNCTION public.end_roster_tx() FROM PUBLIC;
GRANT ALL ON FUNCTION public.end_roster_tx() TO service_role;
GRANT ALL ON FUNCTION public.enforce_lineup_up_cap() TO service_role;
GRANT ALL ON FUNCTION public.enforce_lineup_up_cap() TO anon;
GRANT ALL ON FUNCTION public.enforce_lineup_up_cap() TO authenticated;
GRANT ALL ON FUNCTION public.enforce_roster_rules() TO service_role;
GRANT ALL ON FUNCTION public.enforce_roster_rules() TO anon;
GRANT ALL ON FUNCTION public.enforce_roster_rules() TO authenticated;
REVOKE ALL ON FUNCTION public.enforce_roster_size() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_roster_size() TO service_role;
REVOKE ALL ON FUNCTION public.guard_league_max_teams() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_league_max_teams() TO service_role;
REVOKE ALL ON FUNCTION public.guard_live_draft_members() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_live_draft_members() TO service_role;
REVOKE ALL ON FUNCTION public.guard_live_draft_rosters() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_live_draft_rosters() TO service_role;
REVOKE ALL ON FUNCTION public.guard_live_draft_size() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_live_draft_size() TO service_role;
GRANT ALL ON FUNCTION public.guard_member_is_playing() TO service_role;
GRANT ALL ON FUNCTION public.guard_member_is_playing() TO anon;
GRANT ALL ON FUNCTION public.guard_member_is_playing() TO authenticated;
REVOKE ALL ON FUNCTION public.guard_roster_row_identity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_roster_row_identity() TO service_role;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;
GRANT ALL ON FUNCTION public.handle_new_user() TO anon;
GRANT ALL ON FUNCTION public.handle_new_user() TO authenticated;
GRANT ALL ON FUNCTION public.is_admin(p_user uuid) TO service_role;
GRANT ALL ON FUNCTION public.is_admin(p_user uuid) TO anon;
GRANT ALL ON FUNCTION public.is_admin(p_user uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_commissioner(p_league bigint, p_user uuid) TO service_role;
GRANT ALL ON FUNCTION public.is_commissioner(p_league bigint, p_user uuid) TO anon;
GRANT ALL ON FUNCTION public.is_commissioner(p_league bigint, p_user uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_outsider(p_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_outsider(p_user uuid) TO service_role;
GRANT ALL ON FUNCTION public.is_qa_league(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.is_qa_league(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.is_qa_league(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.is_week_locked(p_season integer, p_week integer) TO service_role;
GRANT ALL ON FUNCTION public.is_week_locked(p_season integer, p_week integer) TO anon;
GRANT ALL ON FUNCTION public.is_week_locked(p_season integer, p_week integer) TO authenticated;
GRANT ALL ON FUNCTION public.league_rules_for_week(p_league bigint, p_season integer, p_week integer, OUT up_count integer, OUT count_score integer) TO service_role;
GRANT ALL ON FUNCTION public.league_rules_for_week(p_league bigint, p_season integer, p_week integer, OUT up_count integer, OUT count_score integer) TO anon;
GRANT ALL ON FUNCTION public.league_rules_for_week(p_league bigint, p_season integer, p_week integer, OUT up_count integer, OUT count_score integer) TO authenticated;
REVOKE ALL ON FUNCTION public.limit_feedback() FROM PUBLIC;
GRANT ALL ON FUNCTION public.limit_feedback() TO service_role;
GRANT ALL ON FUNCTION public.lineup_lock_at(p_season integer, p_week integer) TO service_role;
GRANT ALL ON FUNCTION public.lineup_lock_at(p_season integer, p_week integer) TO anon;
GRANT ALL ON FUNCTION public.lineup_lock_at(p_season integer, p_week integer) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_apply(p_league bigint, p_gymnast bigint, p_auto boolean, p_timed_out boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_apply(p_league bigint, p_gymnast bigint, p_auto boolean, p_timed_out boolean) TO service_role;
REVOKE ALL ON FUNCTION public.live_draft_autopick(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_autopick(p_league bigint) TO service_role;
GRANT ALL ON TABLE public.live_drafts TO service_role;
REVOKE ALL ON FUNCTION public.live_draft_lock(p_league bigint, p_host_only boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_lock(p_league bigint, p_host_only boolean) TO service_role;
REVOKE ALL ON FUNCTION public.live_draft_pause(p_league bigint, p_paused boolean, p_have integer, p_undos integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_pause(p_league bigint, p_paused boolean, p_have integer, p_undos integer) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_pause(p_league bigint, p_paused boolean, p_have integer, p_undos integer) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_pick(p_league bigint, p_n integer, p_gymnast bigint, p_have integer, p_undos integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_pick(p_league bigint, p_n integer, p_gymnast bigint, p_have integer, p_undos integer) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_pick(p_league bigint, p_n integer, p_gymnast bigint, p_have integer, p_undos integer) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_set_autopick(p_league bigint, p_on boolean, p_have integer, p_undos integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_set_autopick(p_league bigint, p_on boolean, p_have integer, p_undos integer) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_set_autopick(p_league bigint, p_on boolean, p_have integer, p_undos integer) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_set_clock(p_league bigint, p_ms integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_set_clock(p_league bigint, p_ms integer) TO service_role;
REVOKE ALL ON FUNCTION public.live_draft_settings(p_league bigint, p_member_ids bigint[], p_order text, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_settings(p_league bigint, p_member_ids bigint[], p_order text, p_seconds integer) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_settings(p_league bigint, p_member_ids bigint[], p_order text, p_seconds integer) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_start(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_start(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_start(p_league bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_sync(p_league bigint, p_have integer, p_undos integer, p_here boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_sync(p_league bigint, p_have integer, p_undos integer, p_here boolean) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_sync(p_league bigint, p_have integer, p_undos integer, p_here boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_team(d public.live_drafts, p_n integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_team(d public.live_drafts, p_n integer) TO service_role;
REVOKE ALL ON FUNCTION public.live_draft_undo(p_league bigint, p_n integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_undo(p_league bigint, p_n integer) TO service_role;
GRANT ALL ON FUNCTION public.live_draft_undo(p_league bigint, p_n integer) TO authenticated;
REVOKE ALL ON FUNCTION public.live_draft_view(p_league bigint, p_have integer, p_undos integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.live_draft_view(p_league bigint, p_have integer, p_undos integer) TO service_role;
GRANT ALL ON FUNCTION public.log_roster_change() TO service_role;
GRANT ALL ON FUNCTION public.log_roster_change() TO anon;
GRANT ALL ON FUNCTION public.log_roster_change() TO authenticated;
REVOKE ALL ON FUNCTION public.members_only_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.members_only_guard() TO service_role;
REVOKE ALL ON FUNCTION public.membership_claim(p_user uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.membership_claim(p_user uuid, p_limit integer) TO service_role;
REVOKE ALL ON FUNCTION public.membership_mode() FROM PUBLIC;
GRANT ALL ON FUNCTION public.membership_mode() TO service_role;
REVOKE ALL ON FUNCTION public.membership_save(p_user uuid, p_is_member boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.membership_save(p_user uuid, p_is_member boolean) TO service_role;
REVOKE ALL ON FUNCTION public.my_access() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_access() TO service_role;
GRANT ALL ON FUNCTION public.my_access() TO authenticated;
GRANT ALL ON FUNCTION public.next_waiver_run(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.next_waiver_run(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.next_waiver_run(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.no_trades_locked(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.no_trades_locked(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.no_trades_locked(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.on_test_date() TO service_role;
GRANT ALL ON FUNCTION public.on_test_date() TO anon;
GRANT ALL ON FUNCTION public.on_test_date() TO authenticated;
GRANT ALL ON FUNCTION public.pending_trade_requests(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.pending_trade_requests(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.pending_trade_requests(p_league bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.process_due_autodrafts() FROM PUBLIC;
GRANT ALL ON FUNCTION public.process_due_autodrafts() TO service_role;
REVOKE ALL ON FUNCTION public.process_due_waivers() FROM PUBLIC;
GRANT ALL ON FUNCTION public.process_due_waivers() TO service_role;
REVOKE ALL ON FUNCTION public.process_live_drafts() FROM PUBLIC;
GRANT ALL ON FUNCTION public.process_live_drafts() TO service_role;
REVOKE ALL ON FUNCTION public.process_waivers_now(p_league bigint, p_request uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.process_waivers_now(p_league bigint, p_request uuid) TO service_role;
GRANT ALL ON FUNCTION public.process_waivers_now(p_league bigint, p_request uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.replace_lineups(p_member bigint, p_season integer, p_weeks integer[], p_picks jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_lineups(p_member bigint, p_season integer, p_weeks integer[], p_picks jsonb) TO service_role;
GRANT ALL ON FUNCTION public.replace_lineups(p_member bigint, p_season integer, p_weeks integer[], p_picks jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.request_trade(p_league bigint, p_drop bigint[], p_add bigint[], p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_trade(p_league bigint, p_drop bigint[], p_add bigint[], p_reason text) TO service_role;
GRANT ALL ON FUNCTION public.request_trade(p_league bigint, p_drop bigint[], p_add bigint[], p_reason text) TO authenticated;
GRANT ALL ON FUNCTION public.resolve_ncaa_team(p_name text) TO service_role;
GRANT ALL ON FUNCTION public.resolve_ncaa_team(p_name text) TO anon;
GRANT ALL ON FUNCTION public.resolve_ncaa_team(p_name text) TO authenticated;
REVOKE ALL ON FUNCTION public.review_trade_request(p_id bigint, p_approve boolean, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_trade_request(p_id bigint, p_approve boolean, p_note text) TO service_role;
GRANT ALL ON FUNCTION public.review_trade_request(p_id bigint, p_approve boolean, p_note text) TO authenticated;
GRANT ALL ON FUNCTION public.rosters_locked() TO service_role;
GRANT ALL ON FUNCTION public.rosters_locked() TO anon;
GRANT ALL ON FUNCTION public.rosters_locked() TO authenticated;
REVOKE ALL ON FUNCTION public.run_autodraft_internal(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.run_autodraft_internal(p_league bigint) TO service_role;
REVOKE ALL ON FUNCTION public.run_autodraft_now(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.run_autodraft_now(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.run_autodraft_now(p_league bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.run_waivers_internal(p_league bigint, p_scheduled_for timestamp with time zone, p_request uuid, p_actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.run_waivers_internal(p_league bigint, p_scheduled_for timestamp with time zone, p_request uuid, p_actor uuid) TO service_role;
REVOKE ALL ON FUNCTION public.save_draft_list(p_member bigint, p_gymnast_ids bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_draft_list(p_member bigint, p_gymnast_ids bigint[]) TO service_role;
GRANT ALL ON FUNCTION public.save_draft_list(p_member bigint, p_gymnast_ids bigint[]) TO authenticated;
GRANT ALL ON FUNCTION public.season_first_friday(p_season integer) TO service_role;
GRANT ALL ON FUNCTION public.season_first_friday(p_season integer) TO anon;
GRANT ALL ON FUNCTION public.season_first_friday(p_season integer) TO authenticated;
GRANT ALL ON FUNCTION public.season_year_for_meet_date(meet_date date) TO service_role;
GRANT ALL ON FUNCTION public.season_year_for_meet_date(meet_date date) TO anon;
GRANT ALL ON FUNCTION public.season_year_for_meet_date(meet_date date) TO authenticated;
REVOKE ALL ON FUNCTION public.set_draft_order(p_league bigint, p_member_ids bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_draft_order(p_league bigint, p_member_ids bigint[]) TO service_role;
GRANT ALL ON FUNCTION public.set_draft_order(p_league bigint, p_member_ids bigint[]) TO authenticated;
REVOKE ALL ON FUNCTION public.set_time_travel(p_as_of timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_time_travel(p_as_of timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.set_time_travel(p_as_of timestamp with time zone) TO authenticated;
REVOKE ALL ON FUNCTION public.stamp_waiver_schedule() FROM PUBLIC;
GRANT ALL ON FUNCTION public.stamp_waiver_schedule() TO service_role;
GRANT ALL ON FUNCTION public.test_date_write_guard() TO service_role;
GRANT ALL ON FUNCTION public.test_date_write_guard() TO anon;
GRANT ALL ON FUNCTION public.test_date_write_guard() TO authenticated;
REVOKE ALL ON FUNCTION public.trade_request_problem(p_league bigint, p_member bigint, p_drop bigint[], p_add bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.trade_request_problem(p_league bigint, p_member bigint, p_drop bigint[], p_add bigint[]) TO service_role;
GRANT ALL ON FUNCTION public.trade_requests_open(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.trade_requests_open(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.trade_requests_open(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.uncommitted_not_in_pool() TO service_role;
GRANT ALL ON FUNCTION public.uncommitted_not_in_pool() TO anon;
GRANT ALL ON FUNCTION public.uncommitted_not_in_pool() TO authenticated;
REVOKE ALL ON FUNCTION public.update_league_settings(p_league bigint, p_patch jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_league_settings(p_league bigint, p_patch jsonb) TO service_role;
GRANT ALL ON FUNCTION public.update_league_settings(p_league bigint, p_patch jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.use_random_draft_order(p_league bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.use_random_draft_order(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.use_random_draft_order(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.validate_waiver_claim() TO service_role;
GRANT ALL ON FUNCTION public.validate_waiver_claim() TO anon;
GRANT ALL ON FUNCTION public.validate_waiver_claim() TO authenticated;
GRANT ALL ON FUNCTION public.waiver_base_order(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.waiver_base_order(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.waiver_base_order(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.waiver_pending_counts(p_league bigint) TO service_role;
GRANT ALL ON FUNCTION public.waiver_pending_counts(p_league bigint) TO anon;
GRANT ALL ON FUNCTION public.waiver_pending_counts(p_league bigint) TO authenticated;
GRANT ALL ON FUNCTION public.waiver_round_order(p_base bigint[], p_method text, p_round integer) TO service_role;
GRANT ALL ON FUNCTION public.waiver_round_order(p_base bigint[], p_method text, p_round integer) TO anon;
GRANT ALL ON FUNCTION public.waiver_round_order(p_base bigint[], p_method text, p_round integer) TO authenticated;
GRANT ALL ON FUNCTION public.waiver_slot(p_day text, p_at timestamp with time zone, p_next boolean) TO service_role;
GRANT ALL ON FUNCTION public.waiver_slot(p_day text, p_at timestamp with time zone, p_next boolean) TO anon;
GRANT ALL ON FUNCTION public.waiver_slot(p_day text, p_at timestamp with time zone, p_next boolean) TO authenticated;
GRANT ALL ON FUNCTION public.week_number_for_meet_date(meet_date date) TO service_role;
GRANT ALL ON FUNCTION public.week_number_for_meet_date(meet_date date) TO anon;
GRANT ALL ON FUNCTION public.week_number_for_meet_date(meet_date date) TO authenticated;
GRANT ALL ON TABLE public.discord_membership TO service_role;
GRANT SELECT ON TABLE public.draft_list_entries TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.draft_list_entries TO authenticated;
GRANT ALL ON TABLE public.draft_list_entries TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.feedback TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.feedback TO authenticated;
GRANT ALL ON TABLE public.feedback TO service_role;
GRANT ALL ON SEQUENCE public.feedback_id_seq TO anon;
GRANT ALL ON SEQUENCE public.feedback_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.feedback_id_seq TO service_role;
GRANT ALL ON TABLE public.sample_scores TO service_role;
GRANT SELECT ON TABLE public.scores TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.scores TO authenticated;
GRANT ALL ON TABLE public.scores TO service_role;
GRANT SELECT ON TABLE public.gymnast_event_week_scores TO anon;
GRANT SELECT ON TABLE public.gymnast_event_week_scores TO authenticated;
GRANT ALL ON TABLE public.gymnast_event_week_scores TO service_role;
GRANT SELECT ON TABLE public.gymnast_aa_week_scores TO anon;
GRANT SELECT ON TABLE public.gymnast_aa_week_scores TO authenticated;
GRANT ALL ON TABLE public.gymnast_aa_week_scores TO service_role;
GRANT SELECT ON TABLE public.gymnast_club_highs TO anon;
GRANT SELECT ON TABLE public.gymnast_club_highs TO authenticated;
GRANT ALL ON TABLE public.gymnast_club_highs TO service_role;
GRANT SELECT ON TABLE public.gymnast_event_scores_all TO anon;
GRANT SELECT ON TABLE public.gymnast_event_scores_all TO authenticated;
GRANT ALL ON TABLE public.gymnast_event_scores_all TO service_role;
GRANT SELECT ON TABLE public.gymnast_event_season_metrics TO anon;
GRANT SELECT ON TABLE public.gymnast_event_season_metrics TO authenticated;
GRANT ALL ON TABLE public.gymnast_event_season_metrics TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.gymnast_injury_reports TO authenticated;
GRANT ALL ON TABLE public.gymnast_injury_reports TO service_role;
GRANT ALL ON SEQUENCE public.gymnast_injury_reports_id_seq TO anon;
GRANT ALL ON SEQUENCE public.gymnast_injury_reports_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.gymnast_injury_reports_id_seq TO service_role;
GRANT SELECT ON TABLE public.gymnasts TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.gymnasts TO authenticated;
GRANT ALL ON TABLE public.gymnasts TO service_role;
GRANT SELECT ON TABLE public.ncaa_meet_teams TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ncaa_meet_teams TO authenticated;
GRANT ALL ON TABLE public.ncaa_meet_teams TO service_role;
GRANT SELECT ON TABLE public.ncaa_meets TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ncaa_meets TO authenticated;
GRANT ALL ON TABLE public.ncaa_meets TO service_role;
GRANT SELECT ON TABLE public.ncaa_teams TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ncaa_teams TO authenticated;
GRANT ALL ON TABLE public.ncaa_teams TO service_role;
GRANT SELECT ON TABLE public.gymnast_meet_schedule TO anon;
GRANT SELECT ON TABLE public.gymnast_meet_schedule TO authenticated;
GRANT ALL ON TABLE public.gymnast_meet_schedule TO service_role;
GRANT ALL ON SEQUENCE public.gymnasts_id_seq TO anon;
GRANT ALL ON SEQUENCE public.gymnasts_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.gymnasts_id_seq TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.injury_reason_hidden TO authenticated;
GRANT ALL ON TABLE public.injury_reason_hidden TO service_role;
GRANT ALL ON TABLE public.league_discord TO service_role;
GRANT SELECT ON TABLE public.league_discord TO authenticated;
GRANT ALL ON TABLE public.league_discord_posts TO service_role;
GRANT ALL ON SEQUENCE public.league_discord_posts_id_seq TO anon;
GRANT ALL ON SEQUENCE public.league_discord_posts_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.league_discord_posts_id_seq TO service_role;
GRANT SELECT ON TABLE public.league_members TO anon;
GRANT SELECT,DELETE ON TABLE public.league_members TO authenticated;
GRANT ALL ON TABLE public.league_members TO service_role;
GRANT INSERT(league_id) ON TABLE public.league_members TO authenticated;
GRANT INSERT(user_id) ON TABLE public.league_members TO authenticated;
GRANT INSERT(team_name),UPDATE(team_name) ON TABLE public.league_members TO authenticated;
GRANT INSERT(team_color_1),UPDATE(team_color_1) ON TABLE public.league_members TO authenticated;
GRANT INSERT(team_color_2),UPDATE(team_color_2) ON TABLE public.league_members TO authenticated;
GRANT INSERT(is_playing) ON TABLE public.league_members TO authenticated;
GRANT ALL ON SEQUENCE public.league_members_id_seq TO anon;
GRANT ALL ON SEQUENCE public.league_members_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.league_members_id_seq TO service_role;
GRANT SELECT ON TABLE public.league_scoring_periods TO anon;
GRANT SELECT ON TABLE public.league_scoring_periods TO authenticated;
GRANT ALL ON TABLE public.league_scoring_periods TO service_role;
GRANT SELECT ON TABLE public.league_transaction_items TO anon;
GRANT SELECT ON TABLE public.league_transaction_items TO authenticated;
GRANT ALL ON TABLE public.league_transaction_items TO service_role;
GRANT ALL ON SEQUENCE public.league_transaction_items_id_seq TO anon;
GRANT ALL ON SEQUENCE public.league_transaction_items_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.league_transaction_items_id_seq TO service_role;
GRANT SELECT ON TABLE public.league_transactions TO anon;
GRANT SELECT ON TABLE public.league_transactions TO authenticated;
GRANT ALL ON TABLE public.league_transactions TO service_role;
GRANT ALL ON SEQUENCE public.league_transactions_id_seq TO anon;
GRANT ALL ON SEQUENCE public.league_transactions_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.league_transactions_id_seq TO service_role;
GRANT SELECT ON TABLE public.leagues TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.leagues TO authenticated;
GRANT ALL ON TABLE public.leagues TO service_role;
GRANT ALL ON SEQUENCE public.leagues_id_seq TO anon;
GRANT ALL ON SEQUENCE public.leagues_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.leagues_id_seq TO service_role;
GRANT SELECT ON TABLE public.lineup_selections TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.lineup_selections TO authenticated;
GRANT ALL ON TABLE public.lineup_selections TO service_role;
GRANT ALL ON SEQUENCE public.lineup_selections_id_seq TO anon;
GRANT ALL ON SEQUENCE public.lineup_selections_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.lineup_selections_id_seq TO service_role;
GRANT ALL ON TABLE public.live_draft_picks TO service_role;
GRANT ALL ON TABLE public.live_draft_seats TO service_role;
GRANT ALL ON TABLE public.membership_settings TO service_role;
GRANT ALL ON SEQUENCE public.ncaa_meets_id_seq TO anon;
GRANT ALL ON SEQUENCE public.ncaa_meets_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ncaa_meets_id_seq TO service_role;
GRANT SELECT ON TABLE public.ncaa_team_aliases TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ncaa_team_aliases TO authenticated;
GRANT ALL ON TABLE public.ncaa_team_aliases TO service_role;
GRANT ALL ON SEQUENCE public.ncaa_teams_id_seq TO anon;
GRANT ALL ON SEQUENCE public.ncaa_teams_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ncaa_teams_id_seq TO service_role;
GRANT ALL ON TABLE public.profiles TO service_role;
GRANT SELECT ON TABLE public.profiles TO anon;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.public_profiles TO service_role;
GRANT SELECT ON TABLE public.public_profiles TO anon;
GRANT SELECT ON TABLE public.public_profiles TO authenticated;
GRANT ALL ON TABLE public.qa_accounts TO service_role;
GRANT SELECT ON TABLE public.qa_time_travel TO anon;
GRANT SELECT ON TABLE public.qa_time_travel TO authenticated;
GRANT ALL ON TABLE public.qa_time_travel TO service_role;
GRANT SELECT ON TABLE public.roster_gymnasts TO anon;
GRANT SELECT,DELETE ON TABLE public.roster_gymnasts TO authenticated;
GRANT ALL ON TABLE public.roster_gymnasts TO service_role;
GRANT INSERT(league_id),UPDATE(league_id) ON TABLE public.roster_gymnasts TO authenticated;
GRANT INSERT(league_member_id),UPDATE(league_member_id) ON TABLE public.roster_gymnasts TO authenticated;
GRANT INSERT(gymnast_id),UPDATE(gymnast_id) ON TABLE public.roster_gymnasts TO authenticated;
GRANT INSERT(sort_order),UPDATE(sort_order) ON TABLE public.roster_gymnasts TO authenticated;
GRANT ALL ON SEQUENCE public.roster_gymnasts_id_seq TO anon;
GRANT ALL ON SEQUENCE public.roster_gymnasts_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.roster_gymnasts_id_seq TO service_role;
GRANT SELECT ON TABLE public.score_import_batches TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.score_import_batches TO authenticated;
GRANT ALL ON TABLE public.score_import_batches TO service_role;
GRANT ALL ON SEQUENCE public.score_import_batches_id_seq TO anon;
GRANT ALL ON SEQUENCE public.score_import_batches_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.score_import_batches_id_seq TO service_role;
GRANT SELECT ON TABLE public.score_import_flagged_rows TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.score_import_flagged_rows TO authenticated;
GRANT ALL ON TABLE public.score_import_flagged_rows TO service_role;
GRANT ALL ON SEQUENCE public.score_import_flagged_rows_id_seq TO anon;
GRANT ALL ON SEQUENCE public.score_import_flagged_rows_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.score_import_flagged_rows_id_seq TO service_role;
GRANT ALL ON SEQUENCE public.scores_id_seq TO anon;
GRANT ALL ON SEQUENCE public.scores_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.scores_id_seq TO service_role;
GRANT SELECT ON TABLE public.team_week_event_results TO anon;
GRANT SELECT ON TABLE public.team_week_event_results TO authenticated;
GRANT ALL ON TABLE public.team_week_event_results TO service_role;
GRANT SELECT ON TABLE public.team_week_scores TO anon;
GRANT SELECT ON TABLE public.team_week_scores TO authenticated;
GRANT ALL ON TABLE public.team_week_scores TO service_role;
GRANT SELECT ON TABLE public.trade_requests TO anon;
GRANT SELECT ON TABLE public.trade_requests TO authenticated;
GRANT ALL ON TABLE public.trade_requests TO service_role;
GRANT ALL ON SEQUENCE public.trade_requests_id_seq TO anon;
GRANT ALL ON SEQUENCE public.trade_requests_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.trade_requests_id_seq TO service_role;
GRANT SELECT ON TABLE public.waiver_claims TO anon;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.waiver_claims TO authenticated;
GRANT ALL ON TABLE public.waiver_claims TO service_role;
GRANT ALL ON SEQUENCE public.waiver_claims_id_seq TO anon;
GRANT ALL ON SEQUENCE public.waiver_claims_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.waiver_claims_id_seq TO service_role;
GRANT SELECT ON TABLE public.waiver_runs TO anon;
GRANT SELECT ON TABLE public.waiver_runs TO authenticated;
GRANT ALL ON TABLE public.waiver_runs TO service_role;
GRANT ALL ON SEQUENCE public.waiver_runs_id_seq TO anon;
GRANT ALL ON SEQUENCE public.waiver_runs_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.waiver_runs_id_seq TO service_role;

-- Limits on what one person can make, and readable names.
create or replace function public.on_test_date() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test'
       and exists (select 1 from public.qa_time_travel t
                   where t.user_id = auth.uid() and t.offset_interval <> interval '0')
$function$;

-- Requests sent at the same moment take turns.
create or replace function public.enforce_lineup_up_cap() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare v_up int; v_count int;
begin
    -- The same lock replace_lineups() takes.
    perform pg_advisory_xact_lock(hashtext('replace_lineups'), new.league_member_id::int);
    if auth.uid() is not null and (new.season_year <> public.current_season() or new.week_number > 20) then
        raise exception 'That week isn''t part of this season' using errcode = 'check_violation';
    end if;
    select up_count into v_up from public.league_rules_for_week(new.league_id, new.season_year, new.week_number);
    select count(*) into v_count from public.lineup_selections
     where league_member_id = new.league_member_id and season_year = new.season_year
       and week_number = new.week_number and event = new.event and gymnast_id <> new.gymnast_id;
    if v_count >= v_up then
        raise exception 'Only % gymnasts can be up on % each week', v_up, new.event using errcode = 'check_violation';
    end if;
    return new;
end $function$;

-- Limits on how much one person can make. Site admins and QA accounts have none.
create or replace function public.limit_new_rows() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_new jsonb := to_jsonb(new);
begin
    -- Scheduled jobs and server functions have no signed-in person.
    if auth.uid() is null or public.is_admin() or exists (select 1 from public.qa_accounts where user_id = auth.uid()) then
        return new;
    end if;
    perform pg_advisory_xact_lock(hashtext('limit_new_rows'), hashtext(auth.uid()::text));
    if tg_table_name = 'leagues' then
        if (select count(*) from public.leagues where commissioner_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
            raise exception 'You can start 10 leagues a day. Try again tomorrow.' using errcode = 'check_violation';
        elsif (select count(*) from public.leagues where commissioner_id = auth.uid()) >= 50 then
            raise exception 'You can host up to 50 leagues' using errcode = 'check_violation';
        end if;
        new.created_at := now();
    elsif tg_table_name = 'league_members' then
        if (select count(*) from public.league_members where user_id = auth.uid()) >= 60 then
            raise exception 'You can be in up to 60 leagues' using errcode = 'check_violation';
        end if;
    elsif tg_table_name = 'waiver_claims' then
        if v_new ->> 'status' <> 'pending' then
            raise exception 'New claims start as open' using errcode = 'check_violation';
        elsif (select count(*) from public.waiver_claims where league_member_id = (v_new ->> 'league_member_id')::bigint and status = 'pending') >= 15 then
            raise exception 'You can have up to 15 pending claims' using errcode = 'check_violation';
        elsif (select count(*) from public.waiver_claims where league_member_id = (v_new ->> 'league_member_id')::bigint and created_at > now() - interval '1 day') >= 100 then
            raise exception 'That''s a lot of claims for one day. Try again tomorrow.' using errcode = 'check_violation';
        end if;
        new.created_at := now();
    elsif tg_table_name = 'trade_requests' then
        if (select count(*) from public.trade_requests where league_member_id = (v_new ->> 'league_member_id')::bigint and status = 'pending') >= 5 then
            raise exception 'You can have up to 5 open requests' using errcode = 'check_violation';
        elsif (select count(*) from public.trade_requests where league_member_id = (v_new ->> 'league_member_id')::bigint and created_at > now() - interval '1 day') >= 30 then
            raise exception 'That''s a lot of requests for one day. Try again tomorrow.' using errcode = 'check_violation';
        end if;
    end if;
    return new;
end $function$;
revoke all on function public.limit_new_rows() from public, anon, authenticated;
do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'waiver_claims', 'trade_requests'] loop
        execute format('create or replace trigger aa_limit_new_rows before insert on public.%I for each row execute function public.limit_new_rows()', t);
    end loop;
end $$;
alter table public.trade_requests add constraint trade_text_length check (length(reason) <= 2000 and length(result_note) <= 2000) not valid;
alter table public.league_transactions add constraint note_length check (length(note) <= 2000) not valid;

-- Names have to be readable, and can't pass for another team. Emoji are fine.
create or replace function public.is_readable_name(p text) returns boolean
language sql immutable set search_path to 'public', 'pg_temp' as $function$
    select p !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0]'
       and p !~ '[\u0300-\u036f\u0483-\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]{4}'
       and length(regexp_replace(p, '[\s\u00a0\u2000-\u200d\u2800\u3000\ufe00-\ufe0f]', '', 'g')) > 0
$function$;
-- Whoever saves a name runs this check, so everyone may.
grant execute on function public.is_readable_name(text) to anon, authenticated, service_role;
alter table public.league_members
    add constraint team_name_readable check (public.is_readable_name(team_name)) not valid,
    add constraint team_name_not_host_label check (not is_playing or lower(btrim(team_name)) <> 'league host') not valid;
alter table public.leagues add constraint league_name_readable check (public.is_readable_name(name)) not valid;
-- The site already explains a taken name when the error mentions league_id_team_name.
create unique index league_members_league_id_team_name_any_case on public.league_members (league_id, lower(btrim(team_name)));

-- A daily copy of every league, and a way to put one back. Only the database owner can use it.
create schema if not exists league_backups;
revoke all on schema league_backups from public, anon, authenticated;

create table if not exists league_backups.copies (
    league_id bigint not null,
    taken_at  timestamptz not null default now(),
    name      text not null,
    hash      text not null,
    data      jsonb not null,       -- table name -> its rows for this league
    primary key (league_id, taken_at)
);
alter table league_backups.copies enable row level security;
revoke all on league_backups.copies from public, anon, authenticated, service_role;

-- Every table that holds a league's data, parents before children.
create or replace function league_backups.tables() returns table (n int, t text, owned_by text)
language sql immutable set search_path to 'pg_catalog' as $function$
    values (1, 'leagues', 'id = $1'),
           (2, 'league_members', 'league_id = $1'),
           (3, 'roster_gymnasts', 'league_id = $1'),
           (4, 'draft_list_entries', 'league_member_id in (select id from public.league_members where league_id = $1)'),
           (5, 'lineup_selections', 'league_id = $1'),
           (6, 'league_scoring_periods', 'league_id = $1'),
           (7, 'waiver_runs', 'league_id = $1'),
           (8, 'waiver_claims', 'league_id = $1'),
           (9, 'league_transactions', 'league_id = $1'),
           (10, 'league_transaction_items', 'transaction_id in (select id from public.league_transactions where league_id = $1)'),
           (11, 'trade_requests', 'league_id = $1'),
           (12, 'live_drafts', 'league_id = $1'),
           (13, 'live_draft_seats', 'league_member_id in (select id from public.league_members where league_id = $1)'),
           (14, 'live_draft_picks', 'league_id = $1'),
           (15, 'league_discord', 'league_id = $1')
$function$;

create or replace function league_backups.read_league(p_league bigint) returns jsonb
language plpgsql stable set search_path to 'pg_catalog' as $function$
declare r record; v jsonb; v_all jsonb := '{}';
begin
    for r in select * from league_backups.tables() order by n loop
        execute format('select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), ''[]'') from public.%I x where %s', r.t, r.owned_by) into v using p_league;
        v_all := v_all || jsonb_build_object(r.t, v);
    end loop;
    return v_all;
end $function$;

-- Copies each league that changed since its last copy, then clears copies older than 30 days
-- (never the newest one, so a deleted league can still be brought back).
create or replace function league_backups.take(p_league bigint default null) returns int
language plpgsql set search_path to 'pg_catalog' as $function$
declare l record; v jsonb; v_done int := 0;
begin
    for l in select id, name from public.leagues where p_league is null or id = p_league loop
        v := league_backups.read_league(l.id);
        if md5(v::text) is distinct from (select hash from league_backups.copies where league_id = l.id order by taken_at desc limit 1) then
            insert into league_backups.copies (league_id, taken_at, name, hash, data) values (l.id, clock_timestamp(), l.name, md5(v::text), v);
            v_done := v_done + 1;
        end if;
    end loop;
    delete from league_backups.copies c where taken_at < now() - interval '30 days'
       and exists (select 1 from league_backups.copies n where n.league_id = c.league_id and n.taken_at > c.taken_at);
    return v_done;
end $function$;

-- Puts one league back as it was in the newest copy taken at or before p_at. Copies the league as it is now first,
-- so a restore can be undone the same way. Other leagues aren't touched.
create or replace function league_backups.restore(p_league bigint, p_at timestamptz default now()) returns text
language plpgsql set search_path to 'pg_catalog' as $function$
declare c league_backups.copies; r record; v_rows int; v_total int := 0;
begin
    select * into c from league_backups.copies where league_id = p_league and taken_at <= p_at order by taken_at desc limit 1;
    if not found then
        raise exception 'No copy of league % from before %', p_league, p_at;
    end if;
    -- Keep everyone else out until it's done, and don't let the league rules judge old rows.
    for r in select * from league_backups.tables() order by n loop
        execute format('lock table public.%I in access exclusive mode', r.t);
        execute format('alter table public.%I disable trigger user', r.t);
    end loop;
    perform league_backups.take(p_league);
    delete from public.leagues where id = p_league;   -- the rest goes with it
    for r in select * from league_backups.tables() order by n loop
        -- People who deleted their account since then can't be put back.
        if r.t = 'league_members' then
            c.data := jsonb_set(c.data, '{league_members}', (select coalesce(jsonb_agg(m), '[]') from jsonb_array_elements(c.data -> 'league_members') m
                                                              where exists (select 1 from auth.users where id = (m ->> 'user_id')::uuid)));
        end if;
        execute format($q$insert into public.%1$I overriding system value
            select x.* from jsonb_populate_recordset(null::public.%1$I, $1) x %2$s$q$, r.t,
            case when r.t in ('roster_gymnasts', 'draft_list_entries', 'lineup_selections', 'waiver_claims', 'trade_requests', 'live_draft_seats', 'live_draft_picks', 'league_transaction_items')
                 then 'where x.league_member_id is null or exists (select 1 from public.league_members m where m.id = x.league_member_id)' else '' end)
            using c.data -> r.t;
        get diagnostics v_rows = row_count;
        v_total := v_total + v_rows;
    end loop;
    for r in select * from league_backups.tables() order by n loop
        execute format('alter table public.%I enable trigger user', r.t);
    end loop;
    return format('%s is back as of %s (%s rows)', c.name, c.taken_at, v_total);
end $function$;
revoke all on all functions in schema league_backups from public, anon, authenticated, service_role;

-- Joining a league takes its invite code.
-- The league an invite link leads to, or null. Works signed out: the invite page names the league.
create or replace function public.league_by_code(p_code text) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select to_jsonb(l) - 'join_code' from public.leagues l where l.join_code = upper(btrim(p_code));
$$;

-- Joins the caller to the league with this code. The table's own checks (one team each, team names,
-- team limit, running drafts, test dates) still apply.
create or replace function public.join_league(p_code text, p_team_name text, p_color_1 text, p_color_2 text)
returns public.league_members
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_league bigint;
    v_row public.league_members;
begin
    if auth.uid() is null then
        raise exception 'Log in to join a league' using errcode = 'insufficient_privilege';
    end if;
    select id into v_league from public.leagues where join_code = upper(btrim(p_code));
    if v_league is null then
        raise exception 'No league has that code' using errcode = 'check_violation';
    end if;
    insert into public.league_members (league_id, user_id, team_name, team_color_1, team_color_2)
    values (v_league, auth.uid(), p_team_name, p_color_1, p_color_2)
    returning * into v_row;
    return v_row;
end $$;

-- Invite codes of the leagues the caller hosts.
create or replace function public.my_invite_codes() returns table (league_id bigint, join_code text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select l.id, l.join_code from public.leagues l where l.commissioner_id = auth.uid();
$$;

revoke execute on function public.league_by_code(text), public.join_league(text, text, text, text), public.my_invite_codes() from public, anon, authenticated;
grant execute on function public.league_by_code(text) to anon, authenticated;
grant execute on function public.join_league(text, text, text, text), public.my_invite_codes() to authenticated;

-- Players join through join_league(). Only a league's host can add their own row directly.
alter policy "Users can join a league as themselves" on public.league_members
    with check (auth.uid() = user_id
        and exists (select 1 from public.leagues l where l.id = league_id and l.commissioner_id = auth.uid()));

-- Browsers can read every league column except the invite code. A new column needs its own grant.
revoke select on public.leagues from anon, authenticated;
do $$ begin
    execute (select format('grant select (%s) on public.leagues to anon, authenticated', string_agg(quote_ident(attname), ', ' order by attnum))
               from pg_attribute
              where attrelid = 'public.leagues'::regclass and attnum > 0 and not attisdropped and attname <> 'join_code');
end $$;

-- League History: rule changes, draft order and teams that leave.
-- What changed, as [{"what": "roster_size", "from": 14, "to": 16}]. The site turns it into words.
alter table public.league_transactions add column changes jsonb;
alter table public.league_transactions drop constraint league_transactions_kind_check;
alter table public.league_transactions add constraint league_transactions_kind_check
    check (kind in ('add', 'drop', 'waiver', 'trade', 'commissioner', 'autodraft', 'rules', 'left'));

-- 1. Rules. Covers every way a signed-in person can change them. Nothing is recorded while the host is alone in the league.
create or replace function public.log_league_rules() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    o jsonb := to_jsonb(old);
    n jsonb := to_jsonb(new);
    v_changes jsonb;
begin
    if auth.uid() is null or not exists (select 1 from public.league_members where league_id = new.id and user_id <> new.commissioner_id) then
        return null;
    end if;
    select jsonb_agg(case when k = 'other_trade_rules' then jsonb_build_object('what', k)   -- House rules can be long, so only that they changed.
                          else jsonb_build_object('what', k, 'from', o -> k, 'to', n -> k) end order by i)
      into v_changes
      from unnest(array['name', 'roster_size', 'up_count', 'count_score', 'trade_mode', 'waiver_process_day', 'waiver_priority',
                        'waiver_start_week', 'late_roster_adds', 'manual_injury_trades', 'any_reason_swaps', 'other_trade_rules', 'autodraft_start_at', 'draft_order']) with ordinality as f(k, i)
     where o -> k is distinct from n -> k;   -- A column that doesn't exist yet is null on both sides.
    -- Turning the random order off comes with a new order, which set_draft_order() records.
    if new.random_draft_order and not old.random_draft_order then
        v_changes := coalesce(v_changes, '[]') || '[{"what": "random_draft_order"}]';
    end if;
    if v_changes is not null then
        insert into public.league_transactions (league_id, kind, actor_id, changes) values (new.id, 'rules', auth.uid(), v_changes);
    end if;
    return null;
end $function$;
revoke all on function public.log_league_rules() from public, anon, authenticated;
create trigger leagues_log_rules after update on public.leagues for each row execute function public.log_league_rules();

-- 2. Draft order. Same as before, plus the record. Moves made within 10 minutes of each other, with nothing in between, are one entry.
create or replace function public.set_draft_order(p_league bigint, p_member_ids bigint[]) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
    i int;
    v_random boolean;
    v_before jsonb;
    v_after jsonb;
    v_last public.league_transactions;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can set the draft order' using errcode = '42501';
    end if;
    if (select count(*) from public.league_members where league_id = p_league and is_playing) <> coalesce(array_length(p_member_ids, 1), 0)
       or exists (select 1 from unnest(p_member_ids) x where x not in (select id from public.league_members where league_id = p_league and is_playing)) then
        raise exception 'The order has to list every team exactly once' using errcode = 'check_violation';
    end if;
    select random_draft_order and autodraft_completed_at is null into v_random from public.leagues where id = p_league for update;
    select jsonb_agg(team_name order by draft_position nulls last, id) into v_before from public.league_members where league_id = p_league and is_playing;
    update public.leagues set random_draft_order = false
     where id = p_league and random_draft_order and autodraft_completed_at is null;
    for i in 1 .. array_length(p_member_ids, 1) loop
        update public.league_members set draft_position = i where id = p_member_ids[i] and league_id = p_league;
    end loop;

    select jsonb_agg(team_name order by draft_position) into v_after from public.league_members where league_id = p_league and is_playing;
    if auth.uid() is null or (v_after = v_before and not v_random)
       or not exists (select 1 from public.league_members m join public.leagues l on l.id = m.league_id where l.id = p_league and m.user_id <> l.commissioner_id) then
        return;
    end if;
    select * into v_last from public.league_transactions where league_id = p_league order by id desc limit 1;
    if v_last.kind = 'rules' and v_last.actor_id = auth.uid() and v_last.created_at > now() - interval '10 minutes'
       and jsonb_array_length(v_last.changes) = 1 and v_last.changes -> 0 ->> 'what' = 'team_order' then
        if v_last.changes -> 0 -> 'from' = v_after then
            delete from public.league_transactions where id = v_last.id;
        else
            update public.league_transactions set changes = jsonb_set(changes, '{0,to}', v_after), created_at = now() where id = v_last.id;
        end if;
    else
        insert into public.league_transactions (league_id, kind, actor_id, changes)
        values (p_league, 'rules', auth.uid(), jsonb_build_array(jsonb_build_object('what', 'team_order', 'from', case when v_random then null else v_before end, 'to', v_after)));
    end if;
end $function$;

-- 3. Quitting. Only once it matters: the team has gymnasts, or the season has started.
create or replace function public.log_member_left() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_count int;
begin
    -- When a whole league is deleted there's no History to add to.
    if not old.is_playing or not exists (select 1 from public.leagues where id = old.league_id) then
        return old;
    end if;
    select count(*) into v_count from public.roster_gymnasts where league_member_id = old.id;
    if v_count > 0 or public.rosters_locked() then
        insert into public.league_transactions (league_id, kind, actor_id, changes)
        values (old.league_id, 'left', auth.uid(), jsonb_build_array(jsonb_build_object('what', 'left', 'team', old.team_name, 'gymnasts', v_count)));
    end if;
    return old;
end $function$;
revoke all on function public.log_member_left() from public, anon, authenticated;
-- Runs after the checks that can refuse a leave, and before the team's gymnasts go.
create trigger zz_log_member_left before delete on public.league_members for each row execute function public.log_member_left();

-- Freshmen's club seasons.
create table public.gymnast_club_seasons (
  gymnast_id bigint primary key references public.gymnasts(id) on delete cascade,
  level text not null,
  season integer not null,
  vault_nqs numeric(6,4), vault_avg numeric(6,4), vault_last numeric(5,3), vault_meets smallint not null,
  bars_nqs numeric(6,4), bars_avg numeric(6,4), bars_last numeric(5,3), bars_meets smallint not null,
  beam_nqs numeric(6,4), beam_avg numeric(6,4), beam_last numeric(5,3), beam_meets smallint not null,
  floor_nqs numeric(6,4), floor_avg numeric(6,4), floor_last numeric(5,3), floor_meets smallint not null,
  source_url text not null,
  created_at timestamptz not null default now()
);
alter table public.gymnast_club_seasons enable row level security;
revoke all on public.gymnast_club_seasons from anon, authenticated;
grant select on public.gymnast_club_seasons to anon, authenticated;
create policy "Club seasons are publicly readable" on public.gymnast_club_seasons for select using (true);

-- What the Road to Nationals loader has read. The loader itself isn't here.
create table public.rtn_meet_sync (
  meet_id bigint primary key references public.ncaa_meets(id) on delete cascade,
  attempts integer not null default 0,
  done boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.rtn_meet_sync enable row level security;
revoke all on public.rtn_meet_sync from anon, authenticated;
