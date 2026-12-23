-- Versus leagues (two sides) and Duel leagues (teams of two). Existing leagues stay Solo: every team for itself.
-- Goes after 20261229_one_per_school.sql and before the site update. Sites without the update keep working.
-- A side's or pair's score is its teams' season totals added up, which the site does. This decides who is with whom.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

alter table public.leagues
    add column format text not null default 'solo' check (format in ('solo', 'versus', 'duel')),
    -- Versus only: what the two sides are called.
    add column side_names text[],
    -- How teams get a side or partner: they choose, at random when the draft starts, or the host does it.
    add column placed_by text not null default 'players' check (placed_by in ('players', 'random', 'host'));
grant select (format, side_names, placed_by) on public.leagues to anon, authenticated;

alter table public.league_members
    -- Versus: 1 or 2. Duel: the same number as the partner, and nobody else in the league.
    add column group_no int,
    -- Duel: the team this one asked to be partners, until they answer.
    add column partner_ask bigint;
grant select (group_no, partner_ask) on public.league_members to anon, authenticated;
grant insert (group_no) on public.league_members to authenticated;

-- A link a Duel player can send to one person. It lets them into the league, as that player's partner, once.
-- It never shows the league's own invite code, which only the host has.
create table public.partner_links (
    league_member_id bigint primary key references public.league_members (id) on delete cascade,
    code text not null unique,
    created_at timestamptz not null default now()
);
alter table public.partner_links enable row level security;
revoke all on public.partner_links from public, anon, authenticated;

-- ---- when things can change ------------------------------------------------

create function public.league_drafted(l public.leagues) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when l.draft_style in ('autodraft', 'live')
                then l.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = l.id and phase <> 'lobby')
                else public.rosters_locked() end
$function$;

create function public.playing_teams(p_league bigint) returns setof public.league_members
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select m.* from public.league_members m where m.league_id = p_league and m.is_playing and not public.team_is_removed(m.id)
$function$;

-- Why this league can't be split evenly, or null when it can. Teams without a side or partner can still go anywhere.
create function public.uneven_groups(p_league bigint) returns text
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues;
    n int; a int; b int;
begin
    select * into l from public.leagues where id = p_league;
    if l.format = 'solo' then return null; end if;
    select count(*), count(*) filter (where group_no = 1), count(*) filter (where group_no = 2) into n, a, b from public.playing_teams(p_league);
    if n % 2 = 1 then
        return format('%s needs an even number of teams, and this league has %s', initcap(l.format), n);
    elsif l.format = 'versus' and greatest(a, b) > n / 2 then
        return format('Both sides need the same number of teams. %s has %s and %s has %s', l.side_names[1], a, l.side_names[2], b);
    end if;
    return null;
end $function$;

-- An uneven league waits to draft. It stops waiting the night before Week 1 locks, so nobody misses the season over it.
create function public.draft_waits_for(p_league bigint) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when public.app_now() < public.lineup_lock_at(public.current_season(), 1) - interval '12 hours' then public.uneven_groups(p_league) end
$function$;

-- ---- rules on the tables ---------------------------------------------------

create function public.guard_league_format() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v text[];
begin
    if new.format = 'versus' then
        v := array[btrim(coalesce(new.side_names[1], '')), btrim(coalesce(new.side_names[2], ''))];
        if v[1] = '' then v[1] := 'Side 1'; end if;
        if v[2] = '' then v[2] := 'Side 2'; end if;
        if length(v[1]) > 30 or length(v[2]) > 30 then
            raise exception 'Side names are up to 30 characters' using errcode = 'check_violation';
        elsif lower(v[1]) = lower(v[2]) then
            raise exception 'The two sides need different names' using errcode = 'check_violation';
        elsif v[1] !~ '[[:alnum:]]' or v[2] !~ '[[:alnum:]]' or array_to_string(v, '') ~ U&'[\0001-\001F\007F-\009F\200B\200E\200F\2028-\202E\2060-\206F\FEFF]' then
            raise exception 'Side names need letters or numbers people can read' using errcode = 'check_violation';
        end if;
        new.side_names := v;
    else
        new.side_names := null;
    end if;
    if new.format <> 'solo' and new.max_teams % 2 = 1 then
        if tg_op = 'UPDATE' and new.format is distinct from old.format then
            new.max_teams := new.max_teams + 1;
        else
            raise exception '% leagues need an even number of teams', initcap(new.format) using errcode = 'check_violation';
        end if;
    end if;
    return new;
end $function$;
create trigger leagues_format before insert or update of format, side_names, max_teams on public.leagues
    for each row execute function public.guard_league_format();

-- A side holds half the league, and a pair holds two. The functions below that move several teams at once check for themselves.
create function public.guard_member_group() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues;
    v_most int;
begin
    if not new.is_playing then new.group_no := null; end if;
    if new.group_no is null or current_setting('gymcord.groups', true) = 'on' then return new; end if;
    select * into l from public.leagues where id = new.league_id for no key update;
    -- Only sides are picked one team at a time. Partners are always joined together.
    if l.format <> 'versus' then
        new.group_no := null;
        return new;
    elsif new.group_no not in (1, 2) then
        raise exception 'Pick one of the two sides' using errcode = 'check_violation';
    end if;
    v_most := public.league_team_limit(l) / 2;
    if (select count(*) from public.playing_teams(l.id) where group_no = new.group_no and id is distinct from new.id) >= v_most then
        raise exception '% is full. Pick the other side.', l.side_names[new.group_no] using errcode = 'check_violation';
    end if;
    return new;
end $function$;
create trigger ad_member_group before insert or update of group_no, is_playing on public.league_members
    for each row execute function public.guard_member_group();

-- When a team goes, its partner is free again, and nobody is left waiting for its answer.
create function public.free_partner() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if exists (select 1 from public.leagues where id = old.league_id and format = 'duel') then
        update public.league_members
           set group_no = case when group_no = old.group_no then null else group_no end, partner_ask = nullif(partner_ask, old.id)
         where league_id = old.league_id and (group_no = old.group_no or partner_ask = old.id);
    end if;
    return null;
end $function$;
create trigger zz_free_partner after delete on public.league_members for each row execute function public.free_partner();

-- ---- putting teams together ------------------------------------------------

create function public.pair_up(p_a bigint, p_b bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_league bigint;
begin
    select league_id into v_league from public.league_members where id = p_a;
    perform set_config('gymcord.groups', 'on', true);
    update public.league_members set group_no = (select coalesce(max(group_no), 0) + 1 from public.league_members where league_id = v_league)
     where id in (p_a, p_b);
    update public.league_members set partner_ask = null
     where league_id = v_league and (id in (p_a, p_b) or partner_ask in (p_a, p_b));
    delete from public.partner_links where league_member_id in (p_a, p_b);
    perform set_config('gymcord.groups', '', true);
end $function$;

-- Everyone still without a side or partner gets one at random. Whoever has one keeps it.
create function public.settle_groups(p_league bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_format text;
    v_ids bigint[];
    v_id bigint;
begin
    select format into v_format from public.leagues where id = p_league for update;
    if v_format = 'solo' then return; end if;
    select coalesce(array_agg(id order by random()), '{}') into v_ids from public.playing_teams(p_league) where group_no is null;
    if v_format = 'versus' then
        perform set_config('gymcord.groups', 'on', true);
        foreach v_id in array v_ids loop
            update public.league_members set group_no =
                (select case when count(*) filter (where group_no = 1) > count(*) filter (where group_no = 2) then 2 else 1 end from public.playing_teams(p_league))
             where id = v_id;
        end loop;
        perform set_config('gymcord.groups', '', true);
    else
        for i in 1 .. cardinality(v_ids) / 2 loop
            perform public.pair_up(v_ids[2 * i - 1], v_ids[2 * i]);
        end loop;
    end if;
end $function$;

-- ---- what players do -------------------------------------------------------

-- The player's own team, with the league locked, once it's clear they may still choose. Used only by the functions below.
create function public.my_choosing_team(p_member bigint, p_format text) returns public.league_members
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members;
    l public.leagues;
begin
    select * into m from public.league_members where id = p_member and user_id = auth.uid() and is_playing;
    if m.id is null or public.team_is_removed(m.id) then
        raise exception 'That isn''t your team' using errcode = '42501';
    end if;
    select * into l from public.leagues where id = m.league_id for update;
    select * into m from public.league_members where id = p_member;
    if l.format <> p_format then
        raise exception 'Your league host changed how this league is played. Reload the page.' using errcode = 'check_violation';
    elsif l.placed_by <> 'players' then
        raise exception '%', case when p_format = 'versus' then 'Players don''t pick their own side in this league' else 'Players don''t pick their own partner in this league' end using errcode = 'check_violation';
    -- A team that has nobody yet can still choose after the draft, until Week 1 locks.
    elsif public.rosters_locked() or (m.group_no is not null and public.league_drafted(l)) then
        raise exception '%', case when p_format = 'versus' then 'It''s too late to pick a side' else 'It''s too late to change partners' end using errcode = 'check_violation';
    end if;
    return m;
end $function$;

create function public.pick_side(p_member bigint, p_side int) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    perform public.my_choosing_team(p_member, 'versus');
    if p_side is null then
        raise exception 'Pick one of the two sides' using errcode = 'check_violation';
    end if;
    update public.league_members set group_no = p_side where id = p_member;
end $function$;

-- Asks someone to be partners. If they already asked you, that's a yes. No team takes the question back.
create function public.ask_partner(p_member bigint, p_to bigint) returns boolean
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members := public.my_choosing_team(p_member, 'duel');
    x public.league_members;
begin
    if m.group_no is not null then
        raise exception 'You already have a partner' using errcode = 'check_violation';
    elsif p_to is null then
        update public.league_members set partner_ask = null where id = p_member;
        return false;
    end if;
    select * into x from public.playing_teams(m.league_id) where id = p_to and id <> p_member;
    if x.id is null then
        raise exception 'That team isn''t in this league anymore' using errcode = 'check_violation';
    elsif x.group_no is not null then
        raise exception '% already has a partner. Ask someone else.', x.team_name using errcode = 'check_violation';
    elsif x.partner_ask = p_member then
        perform public.pair_up(p_member, p_to);
        return true;
    end if;
    update public.league_members set partner_ask = p_to where id = p_member;
    return false;
end $function$;

create function public.answer_partner(p_member bigint, p_from bigint, p_yes boolean) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare m public.league_members := public.my_choosing_team(p_member, 'duel');
begin
    if not exists (select 1 from public.playing_teams(m.league_id) where id = p_from and partner_ask = p_member and group_no is null) then
        raise exception 'They aren''t asking anymore' using errcode = 'check_violation';
    elsif not p_yes then
        update public.league_members set partner_ask = null where id = p_from;
    elsif m.group_no is not null then
        raise exception 'You already have a partner' using errcode = 'check_violation';
    else
        perform public.pair_up(p_member, p_from);
    end if;
end $function$;

create function public.leave_partner(p_member bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare m public.league_members := public.my_choosing_team(p_member, 'duel');
begin
    update public.league_members set group_no = null where league_id = m.league_id and group_no = m.group_no;
end $function$;

create function public.my_partner_link(p_member bigint) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members := public.my_choosing_team(p_member, 'duel');
    v text;
begin
    if m.group_no is not null then
        raise exception 'You already have a partner' using errcode = 'check_violation';
    end if;
    select code into v from public.partner_links where league_member_id = p_member;
    if v is null then
        -- 12 letters, so it's never mistaken for a league's 8-letter code. Same alphabet, with nothing that looks alike.
        select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 32, 1), '') into v
          from (select decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex') b) r, unnest(array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14]) i;
        insert into public.partner_links (league_member_id, code) values (p_member, v);
    end if;
    return v;
end $function$;

-- For someone who already has a team in the league when they open a partner link.
create function public.use_partner_link(p_code text) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_from public.league_members;
    v_mine bigint;
begin
    select m.* into v_from from public.partner_links k join public.league_members m on m.id = k.league_member_id where k.code = upper(btrim(p_code));
    select id into v_mine from public.league_members where league_id = v_from.league_id and user_id = auth.uid();
    if v_mine is null or v_mine = v_from.id then return v_mine; end if;
    if (public.my_choosing_team(v_mine, 'duel')).group_no is not null then
        raise exception 'You already have a partner' using errcode = 'check_violation';
    elsif not exists (select 1 from public.playing_teams(v_from.league_id) where id = v_from.id and group_no is null) then
        raise exception '% already has a partner', v_from.team_name using errcode = 'check_violation';
    end if;
    perform public.pair_up(v_mine, v_from.id);
    return v_mine;
end $function$;

-- ---- joining ---------------------------------------------------------------

create or replace function public.league_by_code(p_code text) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select to_jsonb(l) - 'join_code' || jsonb_build_object('team_limit', public.league_team_limit(l), 'partner', x.id)
      from (select id, null::bigint as member from public.leagues where join_code = upper(btrim(p_code))
            union all
            select m.league_id, m.id from public.partner_links k join public.league_members m on m.id = k.league_member_id where k.code = upper(btrim(p_code))) c
      join public.leagues l on l.id = c.id
      left join public.league_members x on x.id = c.member
     limit 1
$function$;

drop function public.join_league(text, text, text, text);
create function public.join_league(p_code text, p_team_name text, p_color_1 text, p_color_2 text, p_side int default null, p_ask bigint default null)
returns public.league_members
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues;
    v_from bigint;
    v_row public.league_members;
begin
    if auth.uid() is null then
        raise exception 'Log in to join a league' using errcode = 'insufficient_privilege';
    end if;
    select * into l from public.leagues where join_code = upper(btrim(p_code));
    if l.id is null then
        select m.id into v_from from public.partner_links k join public.league_members m on m.id = k.league_member_id where k.code = upper(btrim(p_code));
        select x.* into l from public.leagues x join public.league_members m on m.league_id = x.id where m.id = v_from;
    end if;
    if l.id is null then
        raise exception 'No league has that code' using errcode = 'check_violation';
    end if;
    -- One at a time, so two people can't take the last spot on a side or the same partner.
    select * into l from public.leagues where id = l.id for no key update;
    insert into public.league_members (league_id, user_id, team_name, team_color_1, team_color_2, group_no)
    values (l.id, auth.uid(), p_team_name, p_color_1, p_color_2, case when l.format = 'versus' and l.placed_by = 'players' then p_side end)
    returning * into v_row;
    -- The team is in either way. If the partner was taken a moment ago, the Draft page asks for another.
    if l.format = 'duel' and l.placed_by = 'players' and not public.rosters_locked() then
        if exists (select 1 from public.playing_teams(l.id) where id = v_from and group_no is null) then
            perform public.pair_up(v_from, v_row.id);
        elsif exists (select 1 from public.playing_teams(l.id) where id = p_ask and id <> v_row.id and group_no is null) then
            update public.league_members set partner_ask = p_ask where id = v_row.id;
        end if;
        select * into v_row from public.league_members where id = v_row.id;
    end if;
    return v_row;
end $function$;

-- ---- what the host does ----------------------------------------------------

-- Saves the Format page. p_groups is {"team id": number} for the teams the host moved, with null for no side or partner.
create function public.set_league_format(p_league bigint, p_format text, p_side_names text[], p_placed_by text, p_groups jsonb) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues := public.league_for_host(p_league, 'change sides or partners');
    v_uneven text;
    v_moved int;
begin
    if p_format is null or p_format not in ('solo', 'versus', 'duel') or p_placed_by is null or p_placed_by not in ('players', 'random', 'host') then
        raise exception 'Pick Solo, Versus or Duel' using errcode = 'check_violation';
    end if;
    -- A team the page didn't send keeps its place, in case someone picked a side or a partner while the page was open.
    p_groups := case when p_format = 'solo' then '{}' when p_format <> l.format then coalesce(p_groups, '{}')
                     else (select coalesce(jsonb_object_agg(id, group_no), '{}') from public.league_members where league_id = p_league) || coalesce(p_groups, '{}') end;
    if public.rosters_locked() then
        if p_format <> l.format then
            raise exception 'Week 1 has locked, so the format can''t change' using errcode = 'check_violation';
        elsif exists (select 1 from public.playing_teams(p_league) where group_no is not null and group_no is distinct from (p_groups ->> id::text)::int) then
            raise exception 'Week 1 has locked, so teams can''t change % anymore', case when p_format = 'versus' then 'sides' else 'partners' end using errcode = 'check_violation';
        end if;
    end if;
    if p_format = 'versus' and exists (select 1 from jsonb_each_text(p_groups) where value is not null and value not in ('1', '2')) then
        raise exception 'Pick one of the two sides' using errcode = 'check_violation';
    elsif p_format = 'duel' and exists (select 1 from public.league_members where league_id = p_league and is_playing and p_groups ->> id::text is not null
                                         group by p_groups ->> id::text having count(*) <> 2) then
        raise exception 'Partners come in twos. Reload the page and try again.' using errcode = 'check_violation';
    end if;

    update public.leagues set format = p_format, side_names = p_side_names, placed_by = p_placed_by, settings_updated_at = now() where id = p_league;
    perform set_config('gymcord.groups', 'on', true);
    update public.league_members set group_no = (p_groups ->> id::text)::int
     where league_id = p_league and is_playing and group_no is distinct from (p_groups ->> id::text)::int;
    get diagnostics v_moved = row_count;
    perform set_config('gymcord.groups', '', true);
    update public.league_members m set partner_ask = null
     where m.league_id = p_league and m.partner_ask is not null
       and (p_format <> 'duel' or p_placed_by <> 'players' or m.group_no is not null
            or exists (select 1 from public.league_members x where x.id = m.partner_ask and x.group_no is not null));
    delete from public.partner_links k using public.league_members m
     where m.id = k.league_member_id and m.league_id = p_league and (p_format <> 'duel' or p_placed_by <> 'players' or m.group_no is not null);

    -- Before the draft, an uneven league just waits. After it, nothing would ever even it out.
    if not public.rosters_locked() and public.league_drafted((select x from public.leagues x where x.id = p_league)) then
        v_uneven := public.uneven_groups(p_league);
        if v_uneven is not null then raise exception '%', v_uneven using errcode = 'check_violation'; end if;
    end if;
    if v_moved > 0 and p_format <> 'solo' and p_format = l.format
       and exists (select 1 from public.league_members where league_id = p_league and user_id <> l.commissioner_id) then
        insert into public.league_transactions (league_id, kind, actor_id, changes)
        values (p_league, 'rules', auth.uid(), jsonb_build_array(jsonb_build_object('what', case when p_format = 'versus' then 'sides' else 'partners' end, 'to', v_moved)));
    end if;
end $function$;

-- ---- Analytics ------------------------------------------------------------

-- The gymnasts who scored the most for a team's side or pair. Reads the same view as the page, so it can't show a week that hasn't locked.
create function public.group_top_gymnasts(p_member bigint, p_season int, p_week int) returns table (gymnast_id bigint, league_member_id bigint, points numeric, counted bigint)
language sql stable set search_path to 'public', 'pg_temp' as $function$
    select r.gymnast_id, r.league_member_id, sum(r.score), count(*)
      from public.league_members m
      join public.league_members x on x.league_id = m.league_id and x.group_no = m.group_no
      join public.team_week_event_results r on r.league_member_id = x.id
     where m.id = p_member and r.season_year = p_season and r.week_number <= p_week and r.counted and r.score is not null
     group by 1, 2 order by 3 desc, 1 limit 6
$function$;

-- ---- the drafts, the jobs and the copies -----------------------------------

-- Replaces one piece of a function as it is now, and stops everything if that piece isn't there exactly once.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.edit('public.run_autodraft_internal(bigint)', '    if v_league.autodraft_completed_at is not null then return 0; end if;',
$new$    if v_league.autodraft_completed_at is not null then return 0; end if;
    if public.draft_waits_for(p_league) is not null then
        raise exception '%', public.draft_waits_for(p_league) using errcode = 'check_violation';
    end if;
    perform public.settle_groups(p_league);$new$);
select pg_temp.edit('public.live_draft_start(bigint)', '    if d.phase <> ''lobby'' then return public.live_draft_view(p_league, null, null); end if;',
$new$    if d.phase <> 'lobby' then return public.live_draft_view(p_league, null, null); end if;
    if public.draft_waits_for(p_league) is not null then
        raise exception '%', public.draft_waits_for(p_league) using errcode = 'check_violation';
    end if;
    perform public.settle_groups(p_league);$new$);

-- The autodraft job passes over a league that's waiting. Once Week 1 locks, it also places whoever is left, which covers drafts held elsewhere.
select pg_temp.edit('public.process_due_autodrafts()', 'autodraft_start_at <= now() loop', 'autodraft_start_at <= now() and public.draft_waits_for(id) is null loop');
select pg_temp.edit('public.process_due_autodrafts()', '    return n;', $new$    if public.rosters_locked() then
        for l in select g.id from public.leagues g where g.format <> 'solo'
                   and (select count(*) from public.playing_teams(g.id) where group_no is null) >= case when g.format = 'duel' then 2 else 1 end loop
            perform public.settle_groups(l.id);
        end loop;
    end if;
    return n;$new$);

-- An odd limit would leave one team over.
create or replace function public.league_team_limit(l public.leagues)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when l.format = 'solo' then n else n / 2 * 2 end from (
        select case when l.pool_limit is null then coalesce(l.max_teams, 50)
                    else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end as n) x
$function$;

select pg_temp.edit('public.log_league_rules()', '''pool_limit''])', '''pool_limit'', ''format'', ''side_names'', ''placed_by''])');

select pg_temp.edit('league_backups.tables()', '(17, ''team_warnings'', ''league_member_id in (select id from public.league_members where league_id = $1)'')',
    '(17, ''team_warnings'', ''league_member_id in (select id from public.league_members where league_id = $1)''),
           (18, ''partner_links'', ''league_member_id in (select id from public.league_members where league_id = $1)'')');
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', '''league_transaction_items'')', '''league_transaction_items'', ''partner_links'')');

revoke all on function public.league_drafted(public.leagues), public.playing_teams(bigint), public.uneven_groups(bigint), public.draft_waits_for(bigint),
    public.guard_league_format(), public.guard_member_group(), public.free_partner(), public.pair_up(bigint, bigint), public.settle_groups(bigint),
    public.my_choosing_team(bigint, text), public.pick_side(bigint, int), public.ask_partner(bigint, bigint), public.answer_partner(bigint, bigint, boolean),
    public.leave_partner(bigint), public.my_partner_link(bigint), public.use_partner_link(text), public.join_league(text, text, text, text, int, bigint),
    public.set_league_format(bigint, text, text[], text, jsonb), public.group_top_gymnasts(bigint, int, int) from public, anon, authenticated;
grant execute on function public.pick_side(bigint, int), public.ask_partner(bigint, bigint), public.answer_partner(bigint, bigint, boolean),
    public.leave_partner(bigint), public.my_partner_link(bigint), public.use_partner_link(text), public.join_league(text, text, text, text, int, bigint),
    public.set_league_format(bigint, text, text[], text, jsonb), public.group_top_gymnasts(bigint, int, int) to authenticated;
commit;
