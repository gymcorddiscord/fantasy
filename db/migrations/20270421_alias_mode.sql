-- Alias mode (v0.3.284): players draft aliases, and find out who's who when the draft ends.
--   * After the draft the surprise goes on: aliases nobody drafted stay secret, and players trade for those. A name is known
--     (league_aliases.known_at) from the moment that gymnast is on a roster. Real gymnasts without a known alias can't be added.
--   * leagues.alias_mode: null (off), 'host' (the host picks who each alias is, and can't have a team) or
--     'site' (the host gives aliases and gymnasts, and the site pairs them at random once the last pick is in).
--   * Any member can read rosters, League History and leagues, so nothing there names a gymnast before the draft ends.
--     Picks are kept as aliases. alias_reveal() then fills every roster at once.
--   * league_aliases and league_alias_gymnasts are closed. host_aliases() is for the host, alias_pool() is for everyone and
--     says who's who only after the draft. Being the site admin doesn't open them.
--   * The site sends and gets an alias as its id below zero, in the places where a gymnast's id goes.
--   * A league that already drafted can turn it on too, for trades alone. Everyone on a roster is known by her own name then: a row in
--     league_aliases without an alias.
-- Leagues without it don't change. Run it before the site. Needs 20270416_round_themes. Undo: 20270421_alias_mode_UNDO.sql
begin;
set local lock_timeout = '3s'; -- gives up instead of making both sites wait. It can be run again.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.leagues add column alias_mode text,
    add constraint leagues_alias_mode_ok check (alias_mode is null or (alias_mode in ('host', 'site') and pool_limit is null and not hard_mode and draft_wheel is null and every_team is null and round_themes is null));
grant select (alias_mode) on public.leagues to anon, authenticated;
grant insert (alias_mode) on public.leagues to authenticated;

create table public.league_aliases (
    -- At random, because the order the host typed them in could be a clue.
    id         bigint primary key default floor(random() * 1e13)::bigint + 1,
    league_id  bigint not null references public.leagues(id) on delete cascade,
    -- Null: someone everyone knew before the league had aliases.
    name       text check (name = btrim(name) and length(name) between 1 and 40),
    gymnast_id bigint references public.gymnasts(id) on delete set null,
    place      int not null default 0,
    -- Filled in when the draft ends.
    picked_by  bigint references public.league_members(id) on delete set null,
    pick_n     int,
    -- When everyone found out who it is. A trade can do that too.
    known_at   timestamptz,
    unique (league_id, gymnast_id)
);
create unique index league_aliases_name on public.league_aliases (league_id, lower(name));
create index league_aliases_gymnast on public.league_aliases (gymnast_id);
create index league_aliases_picked_by on public.league_aliases (picked_by);
create table public.league_alias_gymnasts (
    league_id  bigint not null references public.leagues(id) on delete cascade,
    gymnast_id bigint not null references public.gymnasts(id) on delete cascade,
    primary key (league_id, gymnast_id)
);
create index league_alias_gymnasts_gymnast on public.league_alias_gymnasts (gymnast_id);
create table public.alias_list_entries (
    league_id        bigint not null references public.leagues(id) on delete cascade,
    league_member_id bigint not null references public.league_members(id) on delete cascade,
    alias_id         bigint not null references public.league_aliases(id) on delete cascade,
    rank             int not null,
    primary key (league_member_id, alias_id)
);
create index alias_list_entries_league on public.alias_list_entries (league_id);
create index alias_list_entries_alias on public.alias_list_entries (alias_id);
alter table public.live_draft_picks add column alias_id bigint references public.league_aliases(id) on delete set null,
    add constraint live_draft_picks_one_alias unique (league_id, alias_id);
create index live_draft_picks_alias on public.live_draft_picks (alias_id);
-- A trade can ask for an alias. The gymnast is only filled in when it goes through.
alter table public.waiver_claims add column add_alias_id bigint references public.league_aliases(id) on delete cascade,
    alter column add_gymnast_id drop not null,
    add constraint waiver_claims_adds_someone check (add_gymnast_id is not null or add_alias_id is not null);
create unique index waiver_claims_one_pending_alias on public.waiver_claims (league_member_id, add_alias_id, coalesce(drop_gymnast_id, 0)) where status = 'pending';
create index waiver_claims_alias on public.waiver_claims (add_alias_id);

do $$
declare t text;
begin
    foreach t in array array['league_aliases', 'league_alias_gymnasts', 'alias_list_entries'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('revoke all on public.%I from public, anon, authenticated', t);
        execute format('grant all on public.%I to service_role', t);
        execute format('create trigger members_only_guard before insert or update or delete on public.%I for each statement execute function public.members_only_guard()', t);
        execute format('create trigger site_closed_guard before insert or update or delete on public.%I for each statement execute function public.site_closed_guard()', t);
        execute format('create trigger test_date_write_guard before insert or update or delete on public.%I for each row execute function public.test_date_write_guard()', t);
    end loop;
end $$;

-- No draft is on its way or going on, so aliases are for trades from now on.
create function public.alias_trading(l public.leagues) returns boolean language sql immutable set search_path to 'public', 'pg_temp' as $function$
    select l.autodraft_completed_at is not null or l.draft_style not in ('autodraft', 'live')
$function$;

-- One line of plain text, without characters nobody can see.
create function public.alias_name(p_text text) returns text language sql immutable set search_path to 'public', 'pg_temp' as $function$
    select btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\u00AD\u061C\u115F\u1160\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\U000E0000-\U000E007F]', '', 'g'), '\s+', ' ', 'g'))
$function$;

-- The setting itself.
create function public.guard_alias_mode() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_was text;
begin
    if new.alias_mode is not null then
        -- Both would give clues or say it twice.
        new.pool_limit := null;
        new.hard_mode := false;
        -- A school wheel would say where an alias goes. A gymnast wheel would leave nothing to choose.
        if tg_op = 'UPDATE' and old.alias_mode is not null and new.draft_wheel is not null then
            raise exception 'A league with aliases can''t use the wheel. Turn aliases off first.' using errcode = 'check_violation';
        end if;
        -- Themes and one of each say something about who an alias is.
        if tg_op = 'UPDATE' and old.alias_mode is not null and (new.every_team is not null or new.round_themes is not null) then
            raise exception 'A league with aliases can''t have draft themes. Turn aliases off first.' using errcode = 'check_violation';
        end if;
        new.draft_wheel := null;
        new.every_team := null;
        new.round_themes := null;
    end if;
    if tg_op = 'INSERT' then
        if new.alias_mode is not null and new.draft_style not in ('autodraft', 'live') then
            raise exception 'Add everyone''s gymnasts first, then turn aliases on' using errcode = 'check_violation';
        end if;
        return new;
    end if;
    if new.alias_mode is distinct from old.alias_mode then
        -- After a draft on the site too. Off, a trade by name and on again would get around the surprise.
        if public.league_drafted(old) and old.draft_style in ('autodraft', 'live') then
            raise exception 'The draft has started, so aliases can''t change' using errcode = 'check_violation';
        end if;
        if new.alias_mode is not null and public.alias_trading(old) and exists (
            select 1 from public.league_members m where m.league_id = new.id and m.is_playing and not public.team_is_removed(m.id) and not exists (select 1 from public.roster_gymnasts r where r.league_member_id = m.id)) then
            raise exception 'Add everyone''s gymnasts first, then turn aliases on' using errcode = 'check_violation';
        end if;
        -- The draft fills whole teams, so it would get stuck on these.
        if new.alias_mode is not null and not public.alias_trading(old) and exists (select 1 from public.roster_gymnasts where league_id = new.id) then
            raise exception 'Take the gymnasts off every team first, then turn aliases on' using errcode = 'check_violation';
        end if;
        if new.alias_mode = 'host' and exists (select 1 from public.league_members where league_id = new.id and user_id = new.commissioner_id and is_playing) then
            raise exception 'You have a team, so the site has to match the aliases' using errcode = 'check_violation';
        end if;
        if public.open_injury_draft(new.id) is not null then
            raise exception 'Wait until the injury draft is done, then change aliases' using errcode = 'check_violation';
        end if;
        if public.alias_trading(old) and new.alias_mode is not null then
            update public.league_aliases a set known_at = now() where league_id = new.id and known_at is null
               and exists (select 1 from public.roster_gymnasts r where r.league_id = new.id and r.gymnast_id = a.gymnast_id);
            insert into public.league_aliases (league_id, gymnast_id, known_at)
            select league_id, gymnast_id, now() from public.roster_gymnasts where league_id = new.id on conflict (league_id, gymnast_id) do nothing;
            -- A team that was removed can still be brought back. And whoever left in an injury draft was on a team too.
            insert into public.league_aliases (league_id, gymnast_id, known_at)
            select new.id, g.id, now() from public.gymnasts g
             where g.id in (select unnest(t.gymnast_ids) from public.removed_teams t where t.league_id = new.id
                            union all select x.gymnast_id from public.injury_draft_gymnasts x where x.league_id = new.id and x.swapped_at is not null)
            on conflict (league_id, gymnast_id) do update set known_at = coalesce(league_aliases.known_at, excluded.known_at);
        end if;
        -- Waiver wire trades that wait can't go through the other way.
        v_was := coalesce(current_setting('gymcord.privileged', true), '');
        perform set_config('gymcord.privileged', 'on', true);
        update public.waiver_claims c set status = 'invalid', result_note = case when new.alias_mode is null then 'The league host turned aliases off' else 'The league host turned aliases on' end
         where c.league_id = new.id and c.status = 'pending'
           and (new.alias_mode is null and c.add_alias_id is not null
                or old.alias_mode is null and not exists (select 1 from public.league_aliases a where a.league_id = new.id and a.gymnast_id = c.add_gymnast_id and a.known_at is not null));
        perform set_config('gymcord.privileged', v_was, true);
        update public.trade_requests set status = 'cancelled' where league_id = new.id and status = 'pending' and new.alias_mode is null and 0 > any (add_ids);
    elsif new.alias_mode = 'host' and new.commissioner_id is distinct from old.commissioner_id then
        -- The new host has a team, so nobody gets to see who's who from here on.
        new.alias_mode := 'site';
    end if;
    if old.alias_mode = 'host' and new.alias_mode is distinct from 'host' then
        -- The gymnasts stay. Who was who doesn't, so the host knows no more than anyone else.
        insert into public.league_alias_gymnasts (league_id, gymnast_id)
        select league_id, gymnast_id from public.league_aliases where league_id = new.id and gymnast_id is not null and known_at is null on conflict do nothing;
        update public.league_aliases set gymnast_id = null where league_id = new.id and gymnast_id is not null and known_at is null;
    end if;
    return new;
end $function$;
create trigger leagues_alias_mode before insert or update of alias_mode, pool_limit, hard_mode, draft_wheel, every_team, round_themes, commissioner_id on public.leagues for each row execute function public.guard_alias_mode();

create function public.guard_alias_host_team() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if new.is_playing and exists (select 1 from public.leagues where id = new.league_id and alias_mode = 'host' and commissioner_id = new.user_id) then
        raise exception 'You know who every alias is, so you can''t have a team in this league' using errcode = 'check_violation';
    end if;
    return new;
end $function$;
create trigger ae_alias_host_team before insert on public.league_members for each row execute function public.guard_alias_host_team();

-- Why the draft can't start yet, or null when it can.
create function public.alias_waits_for(p_league bigint) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case
        when l.alias_mode is null then null
        when x.names < x.needed then format('The draft needs %s aliases, and there are %s. The league host has to add more.', x.needed, x.names)
        when l.alias_mode = 'host' and x.matched < x.names then format('%s of the aliases %s no gymnast yet. The league host has to match every alias.', x.names - x.matched, case when x.names - x.matched = 1 then 'has' else 'have' end)
        -- 10 to spare, so the last ones left aren't a giveaway.
        when l.alias_mode = 'site' and x.gymnasts < x.names + 10 then format('The draft needs %s gymnasts to match, and there are %s. The league host has to add more.', x.names + 10, x.gymnasts)
        end
      from public.leagues l,
           lateral (select greatest(1, (select count(*) from public.league_members m where m.league_id = l.id and m.is_playing)) * l.roster_size needed,
                           (select count(*) from public.league_aliases a where a.league_id = l.id) names,
                           (select count(*) from public.league_aliases a join public.gymnasts g on g.id = a.gymnast_id and g.active where a.league_id = l.id) matched,
                           (select count(*) from public.league_alias_gymnasts a join public.gymnasts g on g.id = a.gymnast_id and g.active where a.league_id = l.id) gymnasts) x
     where l.id = p_league
$function$;
create or replace function public.draft_waits_for(p_league bigint) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    -- The second rule only applies until 12 hours before Week 1 locks. Aliases always do.
    select coalesce(public.alias_waits_for(p_league),
                    case when public.app_now() < public.lineup_lock_at(public.current_season(), 1) - interval '12 hours' then public.uneven_groups(p_league) end)
$function$;

-- For the league host only. With 'site' there are no matches to see. With 'host' there are, and the host has no team.
create function public.host_aliases(p_league bigint) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare l public.leagues;
begin
    select * into l from public.leagues where id = p_league;
    if l.id is null or auth.uid() is null or l.commissioner_id is distinct from auth.uid() or not public.may_read_leagues() then
        raise exception 'Only the league host can see this' using errcode = '42501';
    end if;
    if l.alias_mode is null then raise exception 'This league doesn''t use aliases' using errcode = 'check_violation'; end if;
    return jsonb_build_object(
        'mode', l.alias_mode,
        'teams', (select count(*) from public.league_members where league_id = l.id and is_playing),
        'max_teams', public.league_team_limit(l),
        'roster_size', l.roster_size,
        'locked', public.league_drafted(l) and not public.alias_trading(l),
        -- Past the draft: what's left is for trades.
        'finished', public.alias_trading(l),
        'aliases', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
                                 'gymnast_id', case when l.alias_mode = 'host' or a.known_at is not null then a.gymnast_id end, 'known', a.known_at is not null) order by a.place, lower(a.name))
                               from public.league_aliases a where a.league_id = l.id), '[]'),
        'gymnasts', case when l.alias_mode = 'site' then coalesce((select jsonb_agg(g.gymnast_id order by g.gymnast_id) from public.league_alias_gymnasts g where g.league_id = l.id), '[]') else '[]' end);
end $function$;

-- p_patch: add [{name, gymnast_id}] (a name that's already there gets this gymnast), change {id, name, gymnast_id}, remove [ids],
-- gymnasts [ids] (all of them, when the site does the matching).
create function public.save_aliases(p_league bigint, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues;
    r record;
    v_place int;
    v_name text;
begin
    select * into l from public.leagues where id = p_league for no key update;
    if l.id is null or auth.uid() is null or l.commissioner_id is distinct from auth.uid() then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    if l.alias_mode is null then raise exception 'This league doesn''t use aliases' using errcode = 'check_violation'; end if;
    if public.alias_trading(l) then
        -- For trades. One that everyone knows stays as it is. When the site does the matching the host may have a team, so nothing here
        -- says if someone is asking for an alias: a new name is always fine, and taking one away never is.
        if l.alias_mode = 'site' and jsonb_array_length(coalesce(p_patch -> 'remove', '[]')) > 0 then
            raise exception 'Aliases can''t be removed after the draft' using errcode = 'check_violation';
        end if;
        perform 1 from public.league_aliases a
         where a.league_id = p_league and a.id in (select x::bigint from jsonb_array_elements_text(coalesce(p_patch -> 'remove', '[]')) x union all select (p_patch -> 'change' ->> 'id')::bigint)
           and a.known_at is not null;
        if found then raise exception 'Everyone knows who that alias is, so it can''t change' using errcode = 'check_violation'; end if;
        if l.alias_mode = 'host' then
            -- Swapping a long term injury for someone healthy is always fine.
            perform 1 from public.league_aliases a
             where a.league_id = p_league and a.id in (select x::bigint from jsonb_array_elements_text(coalesce(p_patch -> 'remove', '[]')) x union all select (p_patch -> 'change' ->> 'id')::bigint)
               and not (p_patch ? 'change' and exists (select 1 from public.gymnasts g where g.id = a.gymnast_id and (g.injury_status = 'long_term' or not g.active)))
               and (exists (select 1 from public.waiver_claims c where c.add_alias_id = a.id and c.status = 'pending')
                    or exists (select 1 from public.trade_requests q where q.league_id = p_league and q.status = 'pending' and -a.id = any (q.add_ids)));
            if found then raise exception 'That alias is on someone''s trade list, so it can''t change' using errcode = 'check_violation'; end if;
        end if;
        select public.alias_name(x ->> 'name') into v_name from jsonb_array_elements(coalesce(p_patch -> 'add', '[]')) x
         where exists (select 1 from public.league_aliases where league_id = p_league and lower(name) = lower(public.alias_name(x ->> 'name'))) limit 1;
        if found then raise exception 'You already have an alias called %', v_name using errcode = 'check_violation'; end if;
        if l.alias_mode = 'host' and (exists (select 1 from jsonb_array_elements(coalesce(p_patch -> 'add', '[]')) x where x ->> 'gymnast_id' is null)
                                      or p_patch ? 'change' and p_patch -> 'change' ->> 'gymnast_id' is null) then
            raise exception 'Pick a gymnast for every new alias' using errcode = 'check_violation';
        end if;
    elsif public.league_drafted(l) then
        raise exception 'The draft has started, so aliases can''t change' using errcode = 'check_violation';
    end if;
    if jsonb_array_length(coalesce(p_patch -> 'add', '[]')) > 1000 or jsonb_array_length(coalesce(p_patch -> 'gymnasts', '[]')) > 2000 then
        raise exception 'That''s too many at once' using errcode = 'check_violation';
    end if;

    if p_patch ? 'remove' then
        delete from public.league_aliases where league_id = p_league and id in (select x::bigint from jsonb_array_elements_text(p_patch -> 'remove') x);
    end if;
    select coalesce(max(place), 0) into v_place from public.league_aliases where league_id = p_league;
    for r in
        select e.i, e.x, 0::bigint as id from jsonb_array_elements(coalesce(p_patch -> 'add', '[]')) with ordinality e(x, i)
        union all select 0, p_patch -> 'change', (p_patch -> 'change' ->> 'id')::bigint where p_patch ? 'change'
        order by 1
    loop
        v_name := public.alias_name(r.x ->> 'name');
        if v_name = '' then raise exception 'Type a name for the alias' using errcode = 'check_violation'; end if;
        if not public.is_readable_name(v_name) then raise exception 'That name has characters nobody can read. Type it again.' using errcode = 'check_violation'; end if;
        if length(v_name) > 40 then raise exception 'An alias can have up to 40 letters: %', left(v_name, 40) using errcode = 'check_violation'; end if;
        if l.alias_mode = 'host' and r.x ->> 'gymnast_id' is not null then
            if not exists (select 1 from public.gymnasts where id = (r.x ->> 'gymnast_id')::bigint and active) then
                raise exception 'That gymnast can''t be drafted' using errcode = 'check_violation';
            end if;
            if exists (select 1 from public.league_aliases where league_id = p_league and gymnast_id = (r.x ->> 'gymnast_id')::bigint
                          and case when r.id > 0 then id <> r.id else lower(name) <> lower(v_name) end) then
                raise exception '%', (select g.first_name || ' ' || g.last_name || coalesce(' already is ' || a.name, ' has already been on a team here') from public.league_aliases a join public.gymnasts g on g.id = a.gymnast_id
                                       where a.league_id = p_league and a.gymnast_id = (r.x ->> 'gymnast_id')::bigint) using errcode = 'check_violation';
            end if;
        end if;
        if r.id > 0 then
            if exists (select 1 from public.league_aliases where league_id = p_league and lower(name) = lower(v_name) and id <> r.id) then
                raise exception 'You already have an alias called %', v_name using errcode = 'check_violation';
            end if;
            update public.league_aliases set name = v_name, gymnast_id = case when l.alias_mode = 'host' then (r.x ->> 'gymnast_id')::bigint end where id = r.id and league_id = p_league;
        else
            insert into public.league_aliases as a (league_id, name, gymnast_id, place)
            values (p_league, v_name, case when l.alias_mode = 'host' then (r.x ->> 'gymnast_id')::bigint end, v_place + r.i)
            on conflict (league_id, lower(name)) do update set gymnast_id = coalesce(excluded.gymnast_id, a.gymnast_id);
        end if;
    end loop;
    if (select count(*) from public.league_aliases where league_id = p_league) > 1000 then
        raise exception 'A league can have up to 1,000 aliases' using errcode = 'check_violation';
    end if;
    if p_patch ? 'gymnasts' and l.alias_mode = 'site' then
        if not public.alias_trading(l) then delete from public.league_alias_gymnasts where league_id = p_league; end if;
        insert into public.league_alias_gymnasts (league_id, gymnast_id)
        select p_league, g.id from public.gymnasts g where g.active and g.id in (select x::bigint from jsonb_array_elements_text(p_patch -> 'gymnasts') x)
        on conflict do nothing;
    end if;
    if l.alias_mode = 'site' and public.alias_trading(l) and (p_patch ? 'add') then
        -- 10 more gymnasts than aliases, always. Otherwise a host who adds one of each knows who it is.
        select 10 + (select count(*) from public.league_aliases where league_id = p_league and gymnast_id is null)
             - (select count(*) from public.league_alias_gymnasts s join public.gymnasts g on g.id = s.gymnast_id and g.active
                 where s.league_id = p_league and not exists (select 1 from public.league_aliases a where a.league_id = p_league and a.gymnast_id = s.gymnast_id)) into v_place;
        if v_place > 0 then raise exception 'Add % more % first, so nobody can work out who''s who', v_place, case when v_place = 1 then 'gymnast' else 'gymnasts' end using errcode = 'check_violation'; end if;
    end if;
    return public.host_aliases(p_league);
end $function$;

-- Every alias, A to Z. Who it is, and who drafted it, only once everyone knows. It doesn't say that one is injured, because
-- injuries are public and that would tell who it is.
create function public.alias_pool(p_league bigint) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare l public.leagues;
begin
    if not public.may_read_leagues() then raise exception 'Gymcord Fantasy is only for members of the Gymcord Discord' using errcode = '42501'; end if;
    select * into l from public.leagues where id = p_league and alias_mode is not null;
    if l.id is null then return null; end if;
    return jsonb_build_object(
        'revealed', public.alias_trading(l),
        'waits_for', case when not public.league_drafted(l) and not public.alias_trading(l) then public.alias_waits_for(l.id) end,
        'aliases', coalesce((select jsonb_agg(case when a.known_at is not null then jsonb_build_array(a.id, a.name, a.gymnast_id, a.picked_by)
                                                   else jsonb_build_array(a.id, a.name) end order by lower(a.name))
                               from public.league_aliases a where a.league_id = l.id), '[]'));
end $function$;

-- Your own list, as ids below zero.
create function public.my_alias_list(p_member bigint) returns bigint[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(array_agg(-e.alias_id order by e.rank, e.alias_id), '{}')
      from public.alias_list_entries e join public.league_members m on m.id = e.league_member_id
     where m.id = p_member and m.user_id = auth.uid() and public.may_read_leagues()
$function$;

-- Who the site picks for a team: the first one left on its list, or anyone left. Never by average or injury, which would be a clue.
create function public.alias_choice(p_league bigint, p_member bigint) returns bigint
language sql volatile security definer set search_path to 'public', 'pg_temp' as $function$
    select a.id
      from public.league_aliases a
      join public.leagues l on l.id = a.league_id and l.alias_mode is not null
      left join public.alias_list_entries e on e.alias_id = a.id and e.league_member_id = p_member
     where a.league_id = p_league and a.pick_n is null
       and not exists (select 1 from public.live_draft_picks p where p.league_id = p_league and p.alias_id = a.id)
     order by e.rank nulls last, random() limit 1
$function$;

-- Who an alias (below zero) is, picking a gymnast now if it has none, or if she left her team. A real gymnast has to be known already.
-- The answer doesn't say if she's behind an alias nobody has met.
create function public.alias_match(p_league bigint, p_id bigint) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    a public.league_aliases;
    v_g bigint;
begin
    if (select alias_mode from public.leagues where id = p_league) is null then return p_id; end if;
    if p_id > 0 then
        if not exists (select 1 from public.league_aliases where league_id = p_league and gymnast_id = p_id and known_at is not null) then
            raise exception 'Pick an alias. Only gymnasts who have been on a team here can be added by name.' using errcode = 'check_violation';
        end if;
        return p_id;
    end if;
    select * into a from public.league_aliases where league_id = p_league and id = -p_id for update;
    if a.id is null then raise exception 'That alias isn''t in this league' using errcode = 'check_violation'; end if;
    if a.known_at is not null or exists (select 1 from public.gymnasts where id = a.gymnast_id and active) then return a.gymnast_id; end if;
    -- From the host's list if anyone on it is left. A long term injury comes last.
    select g.id into v_g
      from public.gymnasts g left join public.league_alias_gymnasts s on s.league_id = p_league and s.gymnast_id = g.id
     where g.active and not exists (select 1 from public.league_aliases x where x.league_id = p_league and x.gymnast_id = g.id)
     order by s.gymnast_id is null, g.injury_status = 'long_term', random() limit 1;
    update public.league_aliases set gymnast_id = v_g where id = a.id;
    return v_g;
end $function$;

-- Everyone knows who it is once she's on a team. Until then she can only get there through the draft, a trade or the host.
create function public.alias_on_roster() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if (select alias_mode from public.leagues where id = new.league_id) is null then return null; end if;
    update public.league_aliases set known_at = coalesce(known_at, now())
     where league_id = new.league_id and gymnast_id = new.gymnast_id
       and (known_at is not null or auth.uid() is null or coalesce(current_setting('gymcord.privileged', true), '') = 'on');
    if not found then raise exception 'In this league, new gymnasts come from the draft and from trades for an alias' using errcode = 'check_violation'; end if;
    return null;
end $function$;
create trigger ab_alias_on_roster after insert on public.roster_gymnasts for each row execute function public.alias_on_roster();

-- The last pick is in: match them if that's still to do, and fill every roster at once.
create function public.alias_reveal(p_league bigint, p_tx bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    r record;
begin
    update public.league_aliases a set picked_by = p.league_member_id, pick_n = p.n
      from public.live_draft_picks p where p.league_id = p_league and p.alias_id = a.id;
    -- Only the drafted ones. A slow draft takes days, so someone who left her team since it started makes way for someone else.
    for r in select id from public.league_aliases where league_id = p_league and pick_n is not null and picked_by is not null loop
        perform public.alias_match(p_league, -r.id);
    end loop;

    perform set_config('gymcord.tx_id', coalesce(p_tx::text, ''), true);
    perform set_config('gymcord.privileged', 'on', true);
    perform set_config('gymcord.live_draft', 'on', true);
    for r in select * from public.league_aliases where league_id = p_league and pick_n is not null and picked_by is not null order by pick_n loop
        insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, r.picked_by, r.gymnast_id);
    end loop;
    update public.live_draft_picks p set gymnast_id = a.gymnast_id from public.league_aliases a where p.league_id = p_league and a.id = p.alias_id and a.known_at is not null;
    perform set_config('gymcord.live_draft', '', true);
    perform public.end_roster_tx();
end $function$;

-- The same turns as an ordinary autodraft, with aliases.
create function public.alias_autodraft(p_league bigint, p_teams bigint[]) returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues;
    d public.live_drafts;
    v_n int;
    v_pick bigint;
begin
    select * into l from public.leagues where id = p_league;
    d.team_ids := p_teams;
    d.rounds := l.roster_size;
    d.turn_order := coalesce(l.draft_order, 'snake');
    for v_n in 0 .. coalesce(cardinality(p_teams), 0) * l.roster_size - 1 loop
        v_pick := public.alias_choice(p_league, public.live_draft_team(d, v_n));
        exit when v_pick is null;
        update public.league_aliases set picked_by = public.live_draft_team(d, v_n), pick_n = v_n where id = v_pick;
    end loop;
    v_n := (select count(*) from public.league_aliases where league_id = p_league and pick_n is not null);
    perform public.alias_reveal(p_league, public.begin_roster_tx(p_league, 'autodraft', 'Autodraft'));
    update public.leagues set autodraft_completed_at = now() where id = p_league;
    return v_n;
end $function$;

revoke all on function public.alias_trading(public.leagues), public.alias_name(text), public.guard_alias_mode(), public.guard_alias_host_team(), public.alias_waits_for(bigint), public.host_aliases(bigint), public.save_aliases(bigint, jsonb),
    public.alias_pool(bigint), public.my_alias_list(bigint), public.alias_choice(bigint, bigint), public.alias_match(bigint, bigint), public.alias_on_roster(), public.alias_reveal(bigint, bigint), public.alias_autodraft(bigint, bigint[]) from public, anon, authenticated;
grant execute on function public.host_aliases(bigint), public.save_aliases(bigint, jsonb), public.alias_pool(bigint), public.my_alias_list(bigint) to authenticated;

-- Everything that already runs a draft.
select pg_temp.edit('public.run_autodraft_internal(bigint)', $a$    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Autodraft');$a$,
$b$    if v_league.alias_mode is not null then return public.alias_autodraft(p_league, v_base); end if;
    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Autodraft');$b$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $a$    if v_pick is null then$a$,
$b$    -- In a league with aliases it's one of those, below zero.
    v_pick := coalesce(-public.alias_choice(p_league, v_team), v_pick);
    if v_pick is null then$b$);
select pg_temp.edit('public.live_draft_apply(bigint, bigint, boolean, boolean)', $a$    if p_gymnast is not null then$a$,
$b$    if (p_gymnast < 0) is distinct from ((select alias_mode from public.leagues where id = p_league) is not null) and p_gymnast is not null then
        raise exception 'That can''t be drafted here' using errcode = 'check_violation';
    end if;
    -- An alias goes on a roster when the draft ends.
    if p_gymnast > 0 then$b$);
select pg_temp.edit('public.live_draft_apply(bigint, bigint, boolean, boolean)', $a$    insert into public.live_draft_picks (league_id, n, league_member_id, gymnast_id, auto, timed_out)
    values (p_league, d.n, v_team, p_gymnast, p_auto, p_timed_out);
$a$,
$b$    insert into public.live_draft_picks (league_id, n, league_member_id, gymnast_id, alias_id, auto, timed_out)
    values (p_league, d.n, v_team, case when p_gymnast > 0 then p_gymnast end, case when p_gymnast < 0 then -p_gymnast end, p_auto, p_timed_out);
    if d.n + 1 >= cardinality(d.team_ids) * d.rounds and (select alias_mode from public.leagues where id = p_league) is not null then
        perform public.alias_reveal(p_league, d.tx_id);
    end if;
$b$);
-- A host who knows who every alias is can't pick for a player. The site can, at random.
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $a$    if d.paused_ms is not null and not public.is_commissioner(p_league) then$a$,
$b$    if not v_mine and exists (select 1 from public.leagues where id = p_league and alias_mode = 'host') then
        raise exception 'The league host knows who every alias is, so only the player can make this pick' using errcode = '42501';
    end if;
    if d.paused_ms is not null and not public.is_commissioner(p_league) then$b$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $a$    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$a$,
$b$    if (select alias_mode from public.leagues where id = p_league) is not null then
        select name into v_name from public.league_aliases where league_id = p_league and id = -p_gymnast;
        if v_name is null then
            raise exception 'That alias isn''t in this draft' using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.live_draft_picks where league_id = p_league and alias_id = -p_gymnast) then
            raise exception '% is already taken. Pick someone else.', v_name using errcode = 'check_violation';
        end if;
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$b$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $a$    if not exists (select 1 from public.gymnasts where id = p_gymnast and active) then$a$,
$b$    if p_gymnast > 0 and not exists (select 1 from public.gymnasts where id = p_gymnast and active) then$b$);
-- After the last pick every pick is sent again, now with who it really was.
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$jsonb_build_array(p.league_member_id, p.gymnast_id, p.auto)$a$, $b$jsonb_build_array(p.league_member_id, coalesce(p.gymnast_id, -p.alias_id), p.auto)$b$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$select case when p_undos is distinct from$a$, $b$select case when (l.alias_mode is not null and d.phase = 'done') or p_undos is distinct from$b$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $a$jsonb_build_array(p.league_member_id, p.gymnast_id)$a$, $b$jsonb_build_array(p.league_member_id, coalesce(p.gymnast_id, -p.alias_id))$b$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $a$v_from := case when p_have is null$a$, $b$v_from := case when (l.alias_mode is not null and v_phase = 'done') or p_have is null$b$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $a$'hard_mode', l.hard_mode,$a$, $b$'hard_mode', l.hard_mode, 'aliases', public.alias_pool(l.id) -> 'aliases',$b$);
select pg_temp.edit('public.save_draft_list(bigint, bigint[])', $a$    delete from public.draft_list_entries where league_member_id = p_member;$a$,
$b$    if exists (select 1 from public.league_members m join public.leagues l on l.id = m.league_id where m.id = p_member and l.alias_mode is not null) then
        -- A page from before aliases would empty the list without a word.
        if exists (select 1 from unnest(p_gymnast_ids) x where x > 0) then raise exception 'This league drafts aliases. Refresh the page to see them.' using errcode = 'check_violation'; end if;
        delete from public.alias_list_entries where league_member_id = p_member;
        insert into public.alias_list_entries (league_id, league_member_id, alias_id, rank)
        select a.league_id, p_member, a.id, min(x.i) from unnest(p_gymnast_ids) with ordinality x(id, i) join public.league_aliases a on a.id = -x.id
         where a.league_id = (select league_id from public.league_members where id = p_member) group by a.id;
        return;
    end if;
    delete from public.draft_list_entries where league_member_id = p_member;$b$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$        hard_mode = coalesce($a$,
$b$        alias_mode = case when p_patch ? 'alias_mode' then nullif(p_patch->>'alias_mode', '') else alias_mode end,
        hard_mode = coalesce($b$);
select pg_temp.edit('public.log_league_rules()', $a$'hard_mode', 'every_team'$a$, $b$'hard_mode', 'alias_mode', 'every_team'$b$);
-- The bot's messages in a slow draft.
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$'gymnast', g.first_name || ' ' || g.last_name,$a$, $b$'gymnast', coalesce(al.name, g.first_name || ' ' || g.last_name),$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$                        join public.gymnasts g on g.id = p.gymnast_id$a$,
$b$                        left join public.gymnasts g on g.id = p.gymnast_id
                        left join public.league_aliases al on al.id = p.alias_id$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$where p.league_id = d.league_id and p.n >= coalesce(d.told_n, 0)$a$, $b$where p.league_id = d.league_id and p.n >= coalesce(d.told_n, 0) and (g.id is not null or al.id is not null)$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$e.gymnast_id = p.gymnast_id),$a$,
$b$e.gymnast_id = p.gymnast_id)
                                                                       or exists (select 1 from public.alias_list_entries e where e.league_member_id = p.league_member_id and e.alias_id = p.alias_id),$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$        'has_list', exists ($a$,
$b$        'has_list', exists (select 1 from public.alias_list_entries e where e.league_member_id = public.live_draft_team(d, d.n)
                               and exists (select 1 from public.leagues where id = p_league and alias_mode is not null)
                               and not exists (select 1 from public.live_draft_picks p where p.league_id = p_league and p.alias_id = e.alias_id))
            or not exists (select 1 from public.leagues where id = p_league and alias_mode is not null) and exists ($b$);

-- Trades. The waiver wire keeps the alias until the trade goes through.
select pg_temp.edit('public.validate_waiver_claim()', $a$        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then$a$,
$b$        if v_league.alias_mode is not null and not public.alias_trading(v_league) then
            raise exception 'In this league, teams get their gymnasts when the draft ends' using errcode = 'check_violation';
        end if;
        if v_league.alias_mode is null and new.add_alias_id is not null
           or new.add_alias_id is not null and not exists (select 1 from public.league_aliases where id = new.add_alias_id and league_id = new.league_id) then
            raise exception 'That alias isn''t in this league' using errcode = 'check_violation';
        end if;
        if new.add_alias_id is not null then
            -- Her own name, if everyone knows it by now.
            select gymnast_id into new.add_gymnast_id from public.league_aliases where id = new.add_alias_id and known_at is not null;
            if new.add_gymnast_id is not null then new.add_alias_id := null; end if;
        elsif v_league.alias_mode is not null and not exists (select 1 from public.league_aliases where league_id = new.league_id and gymnast_id = new.add_gymnast_id and known_at is not null) then
            raise exception 'Pick an alias. Only gymnasts who have been on a team here can be added by name.' using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then$b$);
select pg_temp.edit('public.validate_waiver_claim()', $a$        if not exists (select 1 from public.gymnasts where id = new.add_gymnast_id and active) then$a$,
$b$        if new.add_alias_id is null and not exists (select 1 from public.gymnasts where id = new.add_gymnast_id and active) then$b$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                v_taken_by := null;$a$,
$b$                v_taken_by := null;
                -- A trade before the draft would show who someone is, and take her out of it.
                if v_league.alias_mode is not null and not public.alias_trading(v_league) then
                    update public.waiver_claims set status = 'invalid', result_note = 'The league hadn''t drafted yet', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if c.add_alias_id is not null then
                    -- Everything that can go wrong comes before anyone looks who she is, so a trade that fails never picks a gymnast.
                    if not exists (select 1 from public.league_aliases where id = c.add_alias_id and known_at is not null)
                       and (c.drop_gymnast_id is null and (select count(*) from public.roster_gymnasts where league_member_id = v_member) >= v_league.roster_size
                            or c.drop_gymnast_id is not null and not exists (select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id)) then
                        update public.waiver_claims set run_id = v_run, status = 'invalid',
                               result_note = case when c.drop_gymnast_id is null then 'Roster was full and the claim had no drop' else 'The gymnast you meant to drop already left your roster' end where id = c.id;
                        v_failed := v_failed + 1;
                        continue;
                    end if;
                    c.add_gymnast_id := public.alias_match(p_league, -c.add_alias_id);
                end if;$b$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$set status = 'won', result_note$a$, $b$set status = 'won', add_gymnast_id = c.add_gymnast_id, result_note$b$);
-- Trades the host approves, and the host's own moves, take an alias as its id below zero.
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $a$v_name text; g bigint;$a$, $b$v_name text; g bigint; v_who bigint; v_known timestamptz;$b$);
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $a$    foreach g in array p_add loop$a$,
$b$    foreach g in array p_add loop
        if exists (select 1 from public.leagues where id = p_league and alias_mode is not null) then
            if not (select public.alias_trading(l) from public.leagues l where l.id = p_league) then return 'In this league, teams get their gymnasts when the draft ends'; end if;
            select a.name, case when a.known_at is not null then a.gymnast_id end, a.known_at into v_name, v_who, v_known
              from public.league_aliases a where a.league_id = p_league and (a.id = -g or a.gymnast_id = g and a.known_at is not null);
            if not found then return 'Pick an alias. Only gymnasts who have been on a team here can be added by name'; end if;
            continue when v_known is null;
            g := v_who;
        end if;$b$);
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', $a$values (r.league_id, r.league_member_id, g);$a$, $b$values (r.league_id, r.league_member_id, public.alias_match(r.league_id, g));$b$);
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', $a$    select * into v_league from public.leagues where id = p_league for update;$a$,
$b$    select * into v_league from public.leagues where id = p_league for update;
    if v_league.alias_mode is not null then
        -- An alias gets its gymnast here, so before the draft this would give everyone away.
        if not public.alias_trading(v_league) then raise exception 'In this league, teams get their gymnasts when the draft ends' using errcode = 'check_violation'; end if;
        -- One that everyone knows goes by her own id. Any other stays an alias until every check is done, or an error could say who it is.
        select jsonb_agg(case when nullif(x ->> 'to_member_id', '') is null then x
                              else x || jsonb_build_object('gymnast_id', case when (x ->> 'gymnast_id')::bigint > 0 then public.alias_match(p_league, (x ->> 'gymnast_id')::bigint)
                                   else coalesce((select a.gymnast_id from public.league_aliases a where a.league_id = p_league and a.id = -(x ->> 'gymnast_id')::bigint and a.known_at is not null), (x ->> 'gymnast_id')::bigint) end) end)
          into p_moves from jsonb_array_elements(p_moves) x;
    end if;$b$);

select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', $a$values (p_league, v_to, (m->>'gymnast_id')::bigint);$a$, $b$values (p_league, v_to, public.alias_match(p_league, (m->>'gymnast_id')::bigint));$b$);

-- The preseason injury draft picks from the whole draft pool by name. It starts next season, and doesn't do aliases yet.
select pg_temp.edit('public.save_injury_draft(bigint, timestamptz, bigint[], bigint[])', $a$        raise exception 'Your league has to draft first' using errcode = 'check_violation';$a$,
$b$        raise exception 'Your league has to draft first' using errcode = 'check_violation';
    elsif l.alias_mode is not null then
        raise exception 'Injury drafts don''t work with aliases yet' using errcode = 'check_violation';$b$);
select pg_temp.edit('public.injury_draft(bigint)', $a$        'on', v_season >= (select first_season from public.injury_draft_settings) or public.is_qa_league(p_league),$a$,
$b$        'on', (v_season >= (select first_season from public.injury_draft_settings) or public.is_qa_league(p_league))
              and exists (select 1 from public.leagues where id = p_league and alias_mode is null),$b$);

-- Backups. Aliases come before the picks that point at them.
select pg_temp.edit('league_backups.tables()', $a$(4, 'draft_list_entries',$a$,
$b$(3, 'league_aliases', 'league_id = $1'),
           (3, 'league_alias_gymnasts', 'league_id = $1'),
           (4, 'alias_list_entries', 'league_id = $1'),
           (4, 'draft_list_entries',$b$);
select pg_temp.edit('league_backups.restore(bigint, timestamptz)', $a$ 'draft_list_entries',$a$, $b$ 'draft_list_entries', 'alias_list_entries',$b$);
-- The account behind a pick may be gone by now. The alias itself stays.
select pg_temp.edit('league_backups.restore(bigint, timestamptz)', $a$        execute format($q$insert into public.%1$I overriding$a$, $b$        if r.t = 'league_aliases' then
            c.data := jsonb_set(c.data, '{league_aliases}', (select coalesce(jsonb_agg(case when exists (select 1 from public.league_members m where m.id = (a ->> 'picked_by')::bigint) then a else a || '{"picked_by": null}' end), '[]')
                                                              from jsonb_array_elements(coalesce(c.data -> 'league_aliases', '[]')) a));
        end if;
        execute format($q$insert into public.%1$I overriding$b$);
notify pgrst, 'reload schema';
commit;
