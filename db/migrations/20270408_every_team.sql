-- "Every team has one of each": leagues.every_team lists what every team must have, like {class:SR,transfers,events:4}.
--
--   * One gymnast fills one spot. A senior who transferred is the senior or the transfer, whichever helps the team more, and that can change.
--   * Pick in any order. Once a team has as many picks left as spots to fill, only gymnasts who fill another one can be picked.
--   * Nobody can take the last ones other teams still need.
--   * Who counts as what is settled when the draft starts (every_team_lists), so nobody's team breaks when someone recovers or a class year is corrected.
--   * After the draft a team can drop anyone, but it can't fill up again without one of each. Waivers, trades, swaps and host moves all follow it.
--   * If it can't be done (say the last transfer left the sport), the rule lets go instead of blocking the draft.
--
-- Also counts as injured: anyone hurt after the draft started.
-- What a gymnast fits is a mask: bit 0 for the first thing on the list, bit 1 for the second, and so on. lib/everyTeam.ts does the same sums for the pages.
-- Run it before the site update: the pages ask for leagues.every_team. Needs 20270407_themes.sql and 20270403_injury_draft.sql. Nothing changes for other leagues. Run it while no live draft is running. Undo: 20270408_every_team_UNDO.sql.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.leagues
    add column every_team text[],
    add constraint leagues_every_team_check check (every_team is null or (
        array_ndims(every_team) = 1 and array_lower(every_team, 1) = 1 and cardinality(every_team) between 1 and 8 and draft_style in ('autodraft', 'live')
        and every_team <@ array['freshmen', 'class:SO', 'class:JR', 'class:SR', 'class:5TH', 'events:4', 'events:3', 'events:2', 'events:1', 'transfers', 'elite', 'abroad', 'injured']));
grant select (every_team) on public.leagues to anon, authenticated;
grant insert (every_team) on public.leagues to authenticated;   -- changing it goes through update_league_settings()

-- Who counted as what when the draft started. ids and masks go together. Anyone who fits nothing isn't in it.
create table public.every_team_lists (
    league_id bigint primary key references public.leagues (id) on delete cascade,
    ids bigint[] not null,
    masks int[] not null,
    settled_at timestamptz not null default now()
);
alter table public.every_team_lists enable row level security;
revoke all on public.every_team_lists from public, anon, authenticated;

-- What everybody fits by today's facts.
create function public.every_team_now(p_kinds text[])
returns table (id bigint, mask int) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select p.id, sum(1 << (k.i - 1)::int)::int from unnest(p_kinds) with ordinality k(kind, i), public.pool_gymnasts(k.kind) p group by p.id
$$;

-- What everybody fits in this league: as settled, or by today's facts before the draft. Whoever gets hurt after the draft started counts as
-- injured from then on too, so a team can still find another one late in the season.
create function public.every_team_masks(p_league bigint)
returns table (id bigint, mask int) language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    x public.every_team_lists;
    v_kinds text[] := (select l.every_team from public.leagues l where l.id = p_league);
begin
    if v_kinds is null then return; end if;
    select * into x from public.every_team_lists where league_id = p_league;
    if not found then
        return query select n.id, n.mask from public.every_team_now(v_kinds) n;
    elsif 'injured' = any (v_kinds) then
        return query select coalesce(u.i, j.id), coalesce(u.m, 0) | case when j.id is null then 0 else 1 << (array_position(v_kinds, 'injured') - 1) end
                       from unnest(x.ids, x.masks) u(i, m) full join public.injured_since(x.settled_at) j on j.id = u.i;
    else
        return query select u.i, u.m from unnest(x.ids, x.masks) u(i, m);
    end if;
end $$;

create function public.every_team_settle(p_league bigint)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    delete from public.every_team_lists where league_id = p_league;
    insert into public.every_team_lists (league_id, ids, masks)
    select l.id, coalesce(array_agg(n.id order by n.id), '{}'), coalesce(array_agg(n.mask order by n.id), '{}')
      from public.leagues l left join public.every_team_now(l.every_team) n on true
     where l.id = p_league and l.every_team is not null group by l.id;
$$;

-- How well these gymnasts fill every group of spots at once. The first of these has a bit for each group (0 to 255) where at least one spot can be
-- filled, the second where two can, and so on. It starts with the groups that can be filled completely: each gymnast adds one more spot to the
-- groups that lack it, which moves those bits 2^spot places along. It runs for every team on every pick, so it has to be quick.
create function public.every_team_ranks(p_masks int[])
returns bit(256)[] language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
declare
    -- The groups without spot 0, without spot 1 and so on.
    c_lacks constant bit(256)[] := array[
        x'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        x'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        x'f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0',
        x'ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00',
        x'ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000',
        x'ffffffff00000000ffffffff00000000ffffffff00000000ffffffff00000000',
        x'ffffffffffffffff0000000000000000ffffffffffffffff0000000000000000',
        x'ffffffffffffffffffffffffffffffff00000000000000000000000000000000'];
    -- The groups of one spot, of two spots and so on.
    c_size constant bit(256)[] := array[
        x'6880800080000000800000000000000080000000000000000000000000000000',
        x'1668688068808000688080008000000068808000800000008000000000000000',
        x'0116166816686880166868806880800016686880688080006880800080000000',
        x'0001011601161668011616681668688001161668166868801668688068808000',
        x'0000000100010116000101160116166800010116011616680116166816686880',
        x'0000000000000001000000010001011600000001000101160001011601161668',
        x'0000000000000000000000000000000100000000000000010000000100010116',
        x'0000000000000000000000000000000000000000000000000000000000000001'];
    c_none constant bit(256) := 0::bit(256);
    v_can bit(256) := ~(c_none) << 255 >> 255 << 255;
    v_next bit(256);
    v_ranks bit(256)[] := '{}';
    m int;
begin
    if p_masks is not null then
        foreach m in array p_masks loop
            continue when m = 0;
            v_next := v_can;
            for i in 0 .. 7 loop
                if m & (1 << i) <> 0 then v_next := v_next | ((v_can & c_lacks[i + 1]) >> (1 << i)); end if;
            end loop;
            v_can := v_next;
        end loop;
    end if;
    for k in 1 .. 8 loop
        v_next := v_can & c_size[k];
        exit when v_next = c_none;
        -- A bigger group has at least as many filled.
        for i in 0 .. 7 loop
            v_next := v_next | ((v_next & c_lacks[i + 1]) >> (1 << i));
        end loop;
        v_ranks[k] := v_next;
    end loop;
    return v_ranks;
end $$;

-- How many of the spots in p_spots (a mask) these gymnasts leave empty when they're spread out as well as possible.
create function public.every_team_need(p_masks int[], p_spots int)
returns int language sql immutable set search_path to 'public', 'pg_temp' as $$
    select bit_count(p_spots::bit(8))::int - (select count(*) from unnest(public.every_team_ranks(p_masks)) r where get_bit(r, p_spots) = 1)::int
$$;

-- What a team gets by, as a mask: every spot it can fill, the earliest on the list first.
create function public.every_team_filled(p_masks int[], p_kinds int)
returns int language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
declare v int := 0;
begin
    for i in 0 .. p_kinds - 1 loop
        if public.every_team_need(p_masks, v | (1 << i)) = 0 then v := v | (1 << i); end if;
    end loop;
    return v;
end $$;

create function public.every_team_name(p_kind text)
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
    select case p_kind when 'freshmen' then 'freshman' when 'class:SO' then 'sophomore' when 'class:JR' then 'junior' when 'class:SR' then 'senior' when 'class:5TH' then '5th year'
                       when 'events:4' then 'all-arounder' when 'events:3' then '3-eventer' when 'events:2' then '2-eventer' when 'events:1' then '1-eventer'
                       when 'transfers' then 'transfer' when 'elite' then 'former elite' when 'abroad' then 'international gymnast' when 'injured' then 'injured gymnast' end
$$;

-- "a transfer and an all-arounder", or "transfers and all-arounders".
create function public.every_team_names(p_kinds text[], p_mask int, p_many boolean default false)
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
    select case when count(*) < 2 then coalesce(max(x.name), '') else array_to_string((array_agg(x.name order by x.i))[1:count(*) - 1], ', ') || ' and ' || (array_agg(x.name order by x.i))[count(*)] end
      from (select k.i, case when not p_many then case when k.kind in ('events:4', 'abroad', 'injured') then 'an ' else 'a ' end || public.every_team_name(k.kind)
                             when k.kind = 'freshmen' then 'freshmen' else public.every_team_name(k.kind) || 's' end as name
              from unnest(p_kinds) with ordinality k(kind, i) where p_mask & (1 << (k.i - 1)::int) <> 0) x
$$;

-- Whether a team would be left with fewer open spots than it still has to fill, in words, or null when it's fine.
-- Also fine when nobody who's left could help, not counting anyone who's out for the season: then there's no way to follow the rule.
create function public.every_team_problem(p_member bigint, p_add bigint[], p_drop bigint[])
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    v_after int[];
    v_all int;
    v_need int;
    v_before int;
    v_gone bigint[];    -- swapped out in the injury draft, so they can't come back to this team
begin
    select x.* into l from public.leagues x join public.league_members m on m.league_id = x.id where m.id = p_member and x.every_team is not null;
    if not found then return null; end if;
    -- With this much room left, nothing can be wrong yet.
    if (select count(*) from public.roster_gymnasts where league_member_id = p_member) + cardinality(p_add) + cardinality(l.every_team) <= l.roster_size then return null; end if;
    v_all := (1 << cardinality(l.every_team)) - 1;
    with r as (select gymnast_id from public.roster_gymnasts where league_member_id = p_member and gymnast_id <> all (p_drop) union select unnest(p_add))
    select coalesce(array_agg(coalesce(x.mask, 0)), '{}') into v_after from r left join public.every_team_masks(l.id) x on x.id = r.gymnast_id;
    v_need := public.every_team_need(v_after, v_all);
    if v_need <= l.roster_size - cardinality(v_after) then return null; end if;
    -- A team that's already short can get there one move at a time, as long as everyone it adds helps.
    select public.every_team_need(coalesce(array_agg(x.mask), '{}'), v_all) into v_before from public.roster_gymnasts r join public.every_team_masks(l.id) x on x.id = r.gymnast_id where r.league_member_id = p_member;
    if v_before - v_need >= greatest(1, cardinality(p_add)) then return null; end if;
    select coalesce(array_agg(x.gymnast_id), '{}') into v_gone from public.injury_draft_gymnasts x where x.league_member_id = p_member and public.swapped_out(p_member, x.gymnast_id);
    if not exists (
        select 1 from (select distinct x.mask from public.every_team_masks(l.id) x join public.gymnasts g on g.id = x.id and g.active
                        where x.id <> all (p_add) and g.injury_status <> 'long_term' and x.id <> all (v_gone) and (l.pool_limit is null or x.id in (select p.id from public.pool_gymnasts(l.pool_limit) p))
                          and (x.id = any (p_drop) or not exists (select 1 from public.roster_gymnasts r where r.league_id = l.id and r.gymnast_id = x.id))) h
         where public.every_team_need(v_after || h.mask, v_all) < v_need) then
        return null;
    end if;
    return case when v_need <= v_before then 'This team still needs ' else 'This would leave the team without ' end || public.every_team_names(l.every_team, v_all & ~public.every_team_filled(v_after, cardinality(l.every_team)))
        || case when v_need <= v_before then ', and the draft pool still has someone who fits' else '' end;
end $$;

-- What this team may pick right now, by what a gymnast fits. No rows means anyone. 'why' is what's wrong with the ones that aren't ok.
create function public.every_team_turn(p_league bigint, p_member bigint)
returns table (fits int, ok boolean, why text) language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    v_all int;
    v_left int[];       -- what the gymnasts who are left fit, without anyone who's out for the season
    v_counts int[];     -- and how many of each
    v_mine int[];
    v_need int;         -- spots this team still has to fill
    v_total int;        -- the same for all teams together
    v_open int;         -- picks this team has after this one
    v_tight int[] := '{}';  -- groups of spots that have to be saved for the teams that need them
    v_ranks bit(256)[]; -- every_team_ranks() of the teams that still need someone, one after the other
    v_times int[];      -- and how many teams each of those is for
    v_teams int;        -- how many teams still need someone
    v_mine_now bit(256)[];
    v_then bit(256)[];
    v_better bit(256);  -- groups where this team gets further with one more gymnast
    v_helps boolean[] := '{}';
    v_ok boolean[] := '{}';
    v_why text[] := '{}';
    v_forced boolean;
    v_text text;
begin
    select * into l from public.leagues where id = p_league;
    if l.every_team is null then return; end if;
    v_all := (1 << cardinality(l.every_team)) - 1;

    with m as materialized (select * from public.every_team_masks(p_league)),
         r as materialized (select league_member_id as team, gymnast_id from public.roster_gymnasts where league_id = p_league),
         a as materialized (select coalesce(m.mask, 0) as mask, count(*)::int as n from public.gymnasts g left join m on m.id = g.id
                             where g.active and g.injury_status <> 'long_term' and g.id not in (select r.gymnast_id from r)
                               and (l.pool_limit is null or g.id in (select p.id from public.pool_gymnasts(l.pool_limit) p)) group by 1),
         -- Teams that fit the same are worked out once.
         t as materialized (select x.masks, count(*)::int as teams from (select array(select m.mask from r join m on m.id = r.gymnast_id where r.team = x.id order by 1) as masks
                              from public.league_members x where x.league_id = p_league and x.is_playing and not public.team_is_removed(x.id)) x group by 1),
         f as materialized (select t.masks, t.teams, public.every_team_ranks(t.masks) as ranks from t),
         n as materialized (select f.*, bit_count(v_all::bit(8))::int - (select count(*) from unnest(f.ranks) x where get_bit(x, v_all) = 1)::int as n from f)
    select (select array_agg(a.mask order by a.mask) from a), (select array_agg(a.n order by a.mask) from a),
           (select coalesce(array_agg(coalesce(m.mask, 0)), '{}') from r left join m on m.id = r.gymnast_id where r.team = p_member),
           (select coalesce(sum(n.n * n.teams), 0) from n), (select coalesce(sum(n.teams), 0) from n where n.n > 0),
           (select coalesce(array_agg(x.r), '{}') from n, unnest(n.ranks) x(r) where n.n > 0), (select coalesce(array_agg(n.teams), '{}') from n, unnest(n.ranks) x(r) where n.n > 0)
      into v_left, v_counts, v_mine, v_total, v_teams, v_ranks, v_times;
    if v_left is null or v_total = 0 then return; end if;

    -- Every group of spots where the gymnasts left are just enough (Hall's theorem, over all teams at once).
    -- Teams never need more of a group than all they're missing, so most groups are out before the slow sum.
    select coalesce(array_agg(c.s order by c.size, c.s), '{}') into v_tight
      from (select g.s, bit_count(g.s::bit(8))::int as size, (select coalesce(sum(u.c), 0) from unnest(v_left, v_counts) u(m, c) where u.m & g.s <> 0)::int as have from generate_series(1, v_all) g(s) offset 0) c
      cross join lateral (select c.size * v_teams - coalesce(sum(u.t) filter (where get_bit(u.r, c.s) = 1), 0) as need from unnest(v_ranks, v_times) u(r, t)) x
     where c.have <= least(v_total, c.size * v_teams) and x.need > 0 and x.need >= c.have;
    v_need := public.every_team_need(v_mine, v_all);
    v_open := l.roster_size - cardinality(v_mine) - 1;
    v_forced := v_need > v_open;
    if not v_forced and cardinality(v_tight) = 0 then return; end if;

    if v_forced then
        v_text := format('This team still needs %s, and has %s left', public.every_team_names(l.every_team, v_all & ~public.every_team_filled(v_mine, cardinality(l.every_team))),
                         case when v_open <= 0 then 'one pick' else v_open + 1 || ' picks' end);
    end if;
    v_mine_now := public.every_team_ranks(v_mine);
    for i in 1 .. cardinality(v_left) loop
        v_then := public.every_team_ranks(v_mine || v_left[i]);
        v_better := 0::bit(256);
        for k in 1 .. cardinality(v_then) loop
            v_better := v_better | (v_then[k] & ~coalesce(v_mine_now[k], 0::bit(256)));
        end loop;
        v_helps[i] := get_bit(v_better, v_all) = 1;
        v_ok[i] := v_helps[i] or not v_forced;
        v_why[i] := case when not v_ok[i] then v_text end;
        if v_ok[i] then
            for j in 1 .. cardinality(v_tight) loop
                if v_left[i] & v_tight[j] <> 0 and get_bit(v_better, v_tight[j]) = 0 then
                    v_ok[i] := false;
                    v_why[i] := format('The %s left are being held for teams that still need %s', public.every_team_names(l.every_team, v_tight[j], true), case when bit_count(v_tight[j]::bit(8)) = 1 then 'one' else 'them' end);
                    exit;
                end if;
            end loop;
        end if;
    end loop;
    -- It can't be done anymore, so the rule lets go. A draft never gets stuck on it.
    if not true = any (v_ok) then
        if not true = any (v_helps) then return; end if;
        v_ok := v_helps;
    end if;
    return query select u.f, u.o, u.w from unnest(v_left, v_ok, v_why) u(f, o, w);
end $$;

-- Everyone this team may pick right now, for the site's own picks. Null means anyone.
-- Whoever is out for the season only counts when someone who's left fits the same, or the site could keep trying a pick that's refused.
create function public.every_team_open(p_league bigint, p_member bigint)
returns bigint[] language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_fits int[];
begin
    if not exists (select 1 from public.leagues where id = p_league and every_team is not null) then return null; end if;
    select array_agg(t.fits) filter (where t.ok) into v_fits from public.every_team_turn(p_league, p_member) t;
    if v_fits is null then return null; end if;
    return array(select g.id from public.gymnasts g left join public.every_team_masks(p_league) m on m.id = g.id where g.active and coalesce(m.mask, 0) = any (v_fits));
end $$;

create function public.every_team_check_pick(p_league bigint, p_member bigint, p_gymnast bigint)
returns void language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_why text;
begin
    if not exists (select 1 from public.leagues where id = p_league and every_team is not null) then return; end if;
    select t.why into v_why from public.every_team_turn(p_league, p_member) t
     where not t.ok and t.fits = coalesce((select m.mask from public.every_team_masks(p_league) m where m.id = p_gymnast), 0);
    if v_why is not null then raise exception '%.', v_why using errcode = 'check_violation'; end if;
end $$;

-- How many teams this pool has enough of each for. Nobody should have to draft someone who's out for the season, so they don't count.
create function public.every_team_fits(p_kinds text[], p_limit text)
returns int language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    with a as materialized (select n.mask, count(*) as c from public.every_team_now(p_kinds) n join public.gymnasts g on g.id = n.id and g.active and g.injury_status <> 'long_term'
                             where p_limit is null or n.id in (select p.id from public.pool_gymnasts(p_limit) p) group by 1)
    select min(coalesce((select sum(a.c) from a where a.mask & s <> 0), 0)::int / bit_count(s::bit(8))::int) from generate_series(1, (1 << least(cardinality(p_kinds), 8)) - 1) s
     where p_kinds is not null
$$;

create function public.guard_every_team()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_changed boolean := tg_op = 'INSERT' or new.every_team is distinct from old.every_team;
    v_teams int;
begin
    if tg_op = 'UPDATE' and v_changed and (old.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = new.id and phase <> 'lobby')) then
        raise exception 'The draft has already started, so what every team needs can''t change' using errcode = 'check_violation';
    end if;
    if new.every_team is null then return new; end if;
    if to_jsonb(new) ->> 'draft_wheel' is not null then
        raise exception 'One of each doesn''t work with a wheelie draft' using errcode = 'check_violation';
    end if;
    if public.pool_has(new.pool_limit, 'freshmen') or public.pool_has(new.pool_limit, 'one_per_school') or public.pool_has(new.pool_limit, 'leftovers') then
        raise exception 'One of each doesn''t work with freshmen only, one gymnast per school or a leftover league' using errcode = 'check_violation';
    end if;
    if not (v_changed or new.pool_limit is distinct from old.pool_limit or new.roster_size <> old.roster_size) then return new; end if;
    if cardinality(new.every_team) not between 1 and 8 or cardinality(new.every_team) <> (select count(distinct k) from unnest(new.every_team) k) then
        raise exception 'Pick 1 to 8 different kinds of gymnast' using errcode = 'check_violation';
    end if;
    if cardinality(new.every_team) > new.roster_size then
        raise exception 'Every team needs % different gymnasts, but teams have %', cardinality(new.every_team), new.roster_size using errcode = 'check_violation';
    end if;
    -- After the draft the teams are set, so there's nothing left to count.
    if new.autodraft_completed_at is not null then return new; end if;
    select greatest(2, count(*)) into v_teams from public.league_members where league_id = new.id and is_playing;
    if public.every_team_fits(new.every_team, new.pool_limit) < v_teams then
        raise exception 'There aren''t enough gymnasts to give % teams one of each', v_teams using errcode = 'check_violation';
    end if;
    return new;
end $$;
create trigger leagues_every_team before insert or update on public.leagues for each row execute function public.guard_every_team();

-- Whatever fills a team: a pick, a trade, a waiver, a swap or a host move.
create function public.guard_every_team_roster()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_problem text;
begin
    if not exists (select 1 from public.leagues where id = new.league_id and every_team is not null)
       or coalesce(current_setting('gymcord.team_back', true), '') = 'on'
       -- Saving a new roster order also comes through here as an insert.
       or exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id) then
        return new;
    end if;
    -- Two adds at the same moment take turns, so they see each other.
    perform 1 from public.league_members where id = new.league_member_id for update;
    v_problem := public.every_team_problem(new.league_member_id, array[new.gymnast_id], '{}');
    if v_problem is not null then raise exception '%.', v_problem using errcode = 'check_violation'; end if;
    return new;
end $$;
create trigger ad_every_team before insert on public.roster_gymnasts for each row execute function public.guard_every_team_roster();

-- For the league's pages: the list, and who fits what. Members only.
create function public.every_team_league(p_league bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
    if not public.may_read_leagues() then raise exception 'Log in first' using errcode = '42501'; end if;
    return (select jsonb_build_object('kinds', to_jsonb(l.every_team), 'ids', coalesce(jsonb_agg(m.id order by m.id), '[]'), 'masks', coalesce(jsonb_agg(m.mask order by m.id), '[]'))
              from public.leagues l, public.every_team_masks(l.id) m where l.id = p_league and l.every_team is not null group by l.id);
end $$;

revoke all on function public.every_team_now(text[]), public.every_team_masks(bigint), public.every_team_settle(bigint), public.every_team_ranks(int[]), public.every_team_need(int[], int), public.every_team_filled(int[], int),
    public.every_team_name(text), public.every_team_names(text[], int, boolean), public.every_team_problem(bigint, bigint[], bigint[]), public.every_team_turn(bigint, bigint), public.every_team_open(bigint, bigint),
    public.every_team_check_pick(bigint, bigint, bigint), public.every_team_fits(text[], text), public.guard_every_team(), public.guard_every_team_roster(), public.every_team_league(bigint)
    from public, anon, authenticated;
grant execute on function public.every_team_league(bigint) to authenticated;

-- ---------- Drafts ----------

select pg_temp.edit('public.league_team_limit(public.leagues)', 'case when l.pool_limit is null then coalesce(l.max_teams, 50)
                    else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end as n', 'least(case when l.autodraft_completed_at is null then public.every_team_fits(l.every_team, l.pool_limit) end, case when l.pool_limit is null then coalesce(l.max_teams, 50)
                    else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end) as n');
select pg_temp.edit('public.live_draft_begin(bigint)', '    -- Nobody to take turns with', $e$    -- A slow draft starts by itself, so it goes on and the rule lets go where it has to.
    if exists (select 1 from public.leagues where id = p_league and not coalesce(slow_draft, false) and public.every_team_fits(every_team, pool_limit) < cardinality(v_teams)) then
        raise exception 'There aren''t enough gymnasts to give every team one of each. Change the list in League settings first.' using errcode = 'check_violation';
    end if;
    -- Nobody to take turns with$e$);
select pg_temp.edit('public.live_draft_begin(bigint)', '    perform public.live_draft_set_clock(', '    perform public.every_team_settle(p_league);
    perform public.live_draft_set_clock(');
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', '    delete from public.live_draft_picks where league_id = p_league;', '    delete from public.every_team_lists where league_id = p_league;
    delete from public.live_draft_picks where league_id = p_league;');
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    perform public.live_draft_apply(', '    perform public.every_team_check_pick(p_league, v_team, p_gymnast);
    perform public.live_draft_apply(');
-- coalesce(), because "v_open is null or" made every autodraft three times slower, also in leagues without this rule.
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_pick bigint;', '    v_pick bigint;
    v_open bigint[];');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'r.gymnast_id = e.gymnast_id)', 'r.gymnast_id = e.gymnast_id) and coalesce(e.gymnast_id = any (v_open), true)');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'r.gymnast_id = g.id)', 'r.gymnast_id = g.id) and coalesce(g.id = any (v_open), true)');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '    v_pick bigint;', '    v_pick bigint;
    v_open bigint[];');
select pg_temp.edit('public.run_autodraft_internal(bigint)', 'r.gymnast_id = d.gymnast_id)', 'r.gymnast_id = d.gymnast_id) and coalesce(d.gymnast_id = any (v_open), true)');
select pg_temp.edit('public.run_autodraft_internal(bigint)', 'r.gymnast_id = g.id)', 'r.gymnast_id = g.id) and coalesce(g.id = any (v_open), true)');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_on := coalesce(', '    v_open := public.every_team_open(p_league, v_team);
    v_on := coalesce(');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '    v_tx := public.begin_roster_tx(', '    perform public.every_team_settle(p_league);
    v_tx := public.begin_roster_tx(');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '            v_pick := null;', '            v_pick := null;
            v_open := public.every_team_open(p_league, v_member);');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', '                if public.same_school_teammate(', $e$                if public.every_team_problem(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null)) is not null then
                    update public.waiver_claims set status = 'invalid', result_note = public.every_team_problem(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null)), run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if public.same_school_teammate($e$);
select pg_temp.edit('public.run_injury_draft(bigint)', $e$                    v_note := 'The gymnast you meant to drop already left your roster';
                else$e$, $e$                    v_note := 'The gymnast you meant to drop already left your roster';
                elsif public.every_team_problem(v_member, array[c.add_gymnast_id], array[c.drop_gymnast_id]) is not null then
                    v_note := public.every_team_problem(v_member, array[c.add_gymnast_id], array[c.drop_gymnast_id]);
                else$e$);
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', '    select count(*) into v_n from', '    if public.every_team_problem(p_member, p_add, p_drop) is not null then return public.every_team_problem(p_member, p_add, p_drop); end if;
    select count(*) into v_n from');
select pg_temp.edit('public.partner_swap_problem(bigint, bigint, bigint, bigint)', '    return null;', '    return coalesce(public.every_team_problem(p_from, array[p_get], array[p_give]), public.every_team_problem(p_to, array[p_give], array[p_get]));');
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', '        hard_mode = coalesce((', $e$        every_team = case when p_patch ? 'every_team' then case when jsonb_typeof(p_patch -> 'every_team') = 'array' and p_patch -> 'every_team' <> '[]' then array(select jsonb_array_elements_text(p_patch -> 'every_team')) end else every_team end,
        hard_mode = coalesce(($e$);
select pg_temp.edit('public.log_league_rules()', $e$'hard_mode', 'format'$e$, $e$'hard_mode', 'every_team', 'format'$e$);
select pg_temp.edit('league_backups.tables()', $e$(12, 'live_drafts', 'league_id = $1'),$e$, $e$(12, 'live_drafts', 'league_id = $1'),
           (23, 'every_team_lists', 'league_id = $1'),$e$);
notify pgrst, 'reload schema';
commit;
