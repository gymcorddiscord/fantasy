-- Theme rounds: every round of a draft has its own theme. leagues.round_themes has one row for each round:
--   {"t": "conference:SEC+class:SR", "n": "SEC seniors", "w": "school"}
-- t is the theme (null or missing is anyone), n its name, and w what's on the wheel that round in a wheelie league (missing: the same as leagues.draft_wheel).
--
--   * leagues.themes_spun: the rows are on a wheel instead, and whoever is first in a round spins for its theme. Each one is used once.
--     live_drafts.theme_order has the rows in the order they were drawn, before any wheel turned. Undoing a pick doesn't change them.
--   * When nobody who fits is left for a team, not counting anyone who's out for the season, it can pick anyone. A draft never gets stuck.
--   * Every gymnast keeps the round she's in (roster_gymnasts.round). Whoever replaces her takes over that round and has to fit its theme:
--     waivers, trade requests, partner swaps and host moves all go through theme_plan(). An open spot keeps its round too.
--   * "Injured" is anyone who was injured when the draft started, or at any time since.
--
-- Needs 20270403_injury_draft, 20270405_wheel_drafts, 20270407_themes, 20270408_every_team and 20270415_wheel_ready_only. Nothing changes for other leagues. Run it while no live draft is running.
-- Undo: 20270416_round_themes_UNDO.sql.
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
    add column round_themes jsonb,
    add column themes_spun boolean default false;   -- these can be null, so league copies from before this still restore
grant select (round_themes, themes_spun) on public.leagues to anon, authenticated;
grant insert (round_themes, themes_spun) on public.leagues to authenticated;   -- changing them goes through update_league_settings()

alter table public.live_drafts
    add column theme_order int[] default '{}',   -- rows of round_themes, counting from 0
    add column theme_at timestamptz;                      -- when the last one was drawn

-- The round a gymnast fills, counting from 1. Only in leagues with theme rounds. Nobody can write it from the site.
alter table public.roster_gymnasts add column round smallint;

-- ---------- What a round is ----------

-- This round's row of round_themes, or null: no themes, or its theme hasn't been spun yet.
create function public.round_slot(p_league bigint, p_round int)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when jsonb_typeof(l.round_themes) = 'array' and p_round >= 1 then
               -- Rounds added after a spun draft were never on the wheel, so they're the rows at the end.
               l.round_themes -> case when l.themes_spun then coalesce(d.theme_order[p_round], case when d.phase is distinct from 'live' then p_round - 1 end) else p_round - 1 end end
      from public.leagues l left join public.live_drafts d on d.league_id = l.id where l.id = p_league
$$;

-- The round a live draft is in, or null when it isn't running.
create function public.round_now(p_league bigint)
returns int language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select d.n / cardinality(d.team_ids) + 1 from public.live_drafts d where d.league_id = p_league and d.phase = 'live' and cardinality(d.team_ids) > 0
$$;

-- Whether somebody still has to spin for the theme of the round that's on.
create function public.round_unspun(p_league bigint)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select coalesce((select l.themes_spun and l.round_themes is not null and cardinality(d.theme_order) < d.n / cardinality(d.team_ids) + 1
                       from public.leagues l join public.live_drafts d on d.league_id = l.id
                      where l.id = p_league and d.phase = 'live' and cardinality(d.team_ids) > 0), false)
$$;

-- What's on the wheel for this pick. Without theme rounds it's the same all draft.
create function public.live_draft_wheel(d public.live_drafts, p_n int)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when d.wheel is null or (select l.round_themes from public.leagues l where l.id = d.league_id) is null then d.wheel
                when public.round_unspun(d.league_id) and p_n >= cardinality(d.theme_order) * cardinality(d.team_ids) then null
                when cardinality(d.team_ids) > 0 then coalesce(public.round_slot(d.league_id, p_n / cardinality(d.team_ids) + 1) ->> 'w', d.wheel) end
$$;

-- Everyone who fits a theme in this league.
create function public.theme_fits(p_league bigint, p_theme text)
returns table (id bigint) language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_parts text[] := string_to_array(p_theme, '+');
    -- A list of names is looked up by name. Comparing every gymnast with a long list is slow.
    v_only text := (select substr(x, 6) from unnest(v_parts) x where x ~ '^only:[0-9]{1,9}(,[0-9]{1,9})*$' limit 1);
    v_rest text := nullif(array_to_string(array(select x from unnest(v_parts) x where x <> 'injured' and (v_only is null or x not like 'only:%')), '+'), '');
    v_ids bigint[];
begin
    if v_only is not null then
        v_ids := array(select g.id from public.gymnasts g where g.id in (select x::bigint from unnest(string_to_array(v_only, ',')) x));
        if v_rest is not null then v_ids := array(select p.id from public.pool_gymnasts(v_rest) p where p.id in (select unnest(v_ids))); end if;
    elsif v_rest is not null then
        v_ids := array(select p.id from public.pool_gymnasts(v_rest) p);
    end if;
    if not 'injured' = any (v_parts) then
        return query select unnest(v_ids);
    else
        return query select i.id from public.injured_since((select coalesce(d.started_at, l.autodraft_completed_at, now()) from public.leagues l left join public.live_drafts d on d.league_id = l.id where l.id = p_league)) i
                      where v_ids is null or i.id in (select unnest(v_ids));
    end if;
end $$;

-- Who can't join this team even when nobody has her: on the player's other teams in a leftover league, or replaced in the injury draft.
create function public.theme_not(p_member bigint)
returns bigint[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select array(select o.id from public.leftover_taken(p_member) o)
        || array(select x.gymnast_id from public.injury_draft_gymnasts x where x.league_member_id = p_member and x.swapped_at is not null and public.swapped_out(p_member, x.gymnast_id))
$$;

-- Whether any of p_ids is left for this team, not counting anyone who's out for the season. p_pool is theme_pool(), p_not is theme_not(),
-- and p_drops are gymnasts the team is about to drop. One query for everyone at once: asking for each gymnast was slow.
create function public.theme_left(p_league bigint, p_member bigint, p_ids bigint[], p_pool bigint[], p_one_each boolean, p_not bigint[], p_drops bigint[])
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select exists (select 1 from public.gymnasts g
                    where g.id in (select unnest(p_ids)) and g.active and g.injury_status <> 'long_term' and g.id not in (select unnest(p_not))
                      and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
                      and (p_pool is null or g.id in (select unnest(p_pool)))
                      and (not p_one_each or g.ncaa_team_id not in (select x.ncaa_team_id from public.roster_gymnasts r join public.gymnasts x on x.id = r.gymnast_id
                                                                     where r.league_member_id = p_member and r.gymnast_id <> all (p_drops) and x.ncaa_team_id is not null)))
$$;

-- Everyone in this draft pool, or null for everyone there is.
create function public.theme_pool(p_limit text)
returns bigint[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when p_limit is not null then array(select p.id from public.pool_gymnasts(p_limit) p) end
$$;

-- Everyone who fits this round, or null when anyone will do: no theme, or nobody who fits is left for this team.
create function public.round_open(p_league bigint, p_member bigint, p_round int, p_drops bigint[] default '{}')
returns bigint[] language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_theme text := public.round_slot(p_league, p_round) ->> 't';
    v_limit text;
    v_ids bigint[];
begin
    if v_theme is null then return null; end if;
    v_ids := array(select f.id from public.theme_fits(p_league, v_theme) f);
    select pool_limit into v_limit from public.leagues where id = p_league;
    return case when public.theme_left(p_league, p_member, v_ids, public.theme_pool(v_limit), coalesce(public.pool_has(v_limit, 'one_per_school'), false), public.theme_not(p_member), p_drops) then v_ids end;
end $$;

-- ---------- Setting it up ----------

create function public.guard_round_themes()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_changed boolean := tg_op = 'INSERT' or new.round_themes is distinct from old.round_themes or new.themes_spun is distinct from old.themes_spun;
    v_size int;
    v_bad int;
    v_pool bigint[];
    v_theme text;
    v_at int;
begin
    if new.round_themes is null then
        new.themes_spun := false;
        if not v_changed then return new; end if;
    end if;
    if tg_op = 'UPDATE' and v_changed and (old.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = new.id and phase <> 'lobby')) then
        raise exception 'The draft has already started, so the themes can''t change' using errcode = 'check_violation';
    end if;
    if new.round_themes is null then return new; end if;
    -- The table's own check on roster_size comes after this, so a huge one has to stop here.
    if new.roster_size is null or new.roster_size not between 5 and 50 then
        raise exception 'Rosters have 5 to 50 gymnasts' using errcode = 'check_violation';
    end if;

    if v_changed then
        if length(new.round_themes::text) > 60000 or jsonb_typeof(new.round_themes) <> 'array' then
            raise exception 'Pick a theme for each round' using errcode = 'check_violation';
        end if;
        if jsonb_array_length(new.round_themes) not between 1 and 50 or exists (select 1 from jsonb_array_elements(new.round_themes) x where jsonb_typeof(x) <> 'object') then
            raise exception 'Pick a theme for each round' using errcode = 'check_violation';
        end if;
        -- Only what the site knows.
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', nullif(x ->> 't', ''), 'n', case when nullif(x ->> 't', '') is not null then nullif(trim(x ->> 'n'), '') end, 'w', x ->> 'w')) order by i)
          into new.round_themes from jsonb_array_elements(new.round_themes) with ordinality e(x, i);
        select i into v_bad from jsonb_array_elements(new.round_themes) with ordinality e(x, i)
         where x ? 't' and (not public.theme_ok(x ->> 't') or not x ? 'n' or length(x ->> 'n') > 40 or not public.is_readable_name(x ->> 'n')) or x ? 'w' and x ->> 'w' not in ('school', 'gymnast') limit 1;   -- stops at the first one
        if v_bad is not null then
            raise exception 'Round %: pick a theme from the list', v_bad using errcode = 'check_violation';
        end if;
        if not exists (select 1 from jsonb_array_elements(new.round_themes) x where x ? 't') then
            raise exception 'Pick a theme for at least one round' using errcode = 'check_violation';
        end if;
    end if;
    -- A new round is for anyone. With fewer rounds, the last ones go.
    v_size := jsonb_array_length(new.round_themes);
    if v_size < new.roster_size then
        new.round_themes := new.round_themes || (select jsonb_agg('{}'::jsonb) from generate_series(v_size + 1, new.roster_size));
    elsif v_size > new.roster_size and new.autodraft_completed_at is null then
        new.round_themes := (select jsonb_agg(x order by i) from jsonb_array_elements(new.round_themes) with ordinality e(x, i) where i <= new.roster_size);
    end if;

    if new.every_team is not null then
        raise exception 'Pick theme rounds or one of each, not both' using errcode = 'check_violation';
    end if;
    if new.draft_style not in ('autodraft', 'live') then
        raise exception 'Theme rounds are for leagues that draft on the site' using errcode = 'check_violation';
    end if;
    if new.themes_spun and new.draft_style <> 'live' then
        raise exception 'A wheel can only pick the themes in a live or slow draft' using errcode = 'check_violation';
    end if;
    if new.autodraft_completed_at is null and (v_changed or new.pool_limit is distinct from old.pool_limit) then
        v_pool := array(select g.id from public.gymnasts g where g.active and (new.pool_limit is null or g.id in (select p.id from public.pool_gymnasts(new.pool_limit) p)));
        -- One list at a time, and each theme once. Comparing every gymnast with every list takes minutes.
        for v_theme, v_at in select e.x ->> 't', min(e.i) from jsonb_array_elements(new.round_themes) with ordinality e(x, i) where e.x ? 't' group by 1 order by 2 loop
            if not v_pool && array(select f.id from public.theme_fits(new.id, v_theme) f) then
                v_bad := v_at;
                exit;
            end if;
        end loop;
        if v_bad is not null then
            raise exception 'Nobody in the draft pool fits round % (%)', v_bad, new.round_themes -> (v_bad - 1) ->> 'n' using errcode = 'check_violation';
        end if;
    end if;
    return new;
end $$;
create trigger leagues_round_themes before insert or update on public.leagues for each row execute function public.guard_round_themes();

-- ---------- The wheel that picks a round's theme ----------

-- Draws the theme for the round that's on, if nobody has. Only call it with the league locked. True when it drew one.
create function public.live_draft_draw_theme(p_league bigint)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_row int;
begin
    if not public.round_unspun(p_league) then return false; end if;
    select i - 1 into v_row from public.leagues l, public.live_drafts d, jsonb_array_elements(l.round_themes) with ordinality e(x, i)
     where l.id = p_league and d.league_id = p_league and (i - 1)::int <> all (d.theme_order) order by gen_random_uuid() limit 1;
    update public.live_drafts set theme_order = theme_order || v_row, theme_at = clock_timestamp() where league_id = p_league;
    return true;
end $$;

-- The button, for whoever is first in the round. A second tap gets the same theme.
create function public.live_draft_spin_theme(p_league bigint, p_n int, p_have int default null, p_undos int default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    -- The league host can do it for someone who's away, like picking for them.
    if not exists (select 1 from public.league_members where id = public.live_draft_team(d, d.n) and user_id = auth.uid()) and not public.is_commissioner(p_league) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null then raise exception 'The draft is paused' using errcode = 'check_violation'; end if;
    -- Watching the wheel doesn't cost anyone time.
    if public.live_draft_draw_theme(p_league) then
        update public.live_drafts set turn_ends_at = turn_ends_at + interval '6 seconds', auto_at = auto_at + interval '6 seconds' where league_id = p_league;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

create function public.round_check_pick(p_league bigint, p_member bigint, p_gymnast bigint)
returns void language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_open bigint[];
begin
    if public.round_unspun(p_league) then
        raise exception 'Spin for this round''s theme first. If you don''t see the wheel, refresh the page.' using errcode = 'check_violation';
    end if;
    v_open := public.round_open(p_league, p_member, public.round_now(p_league));
    if p_gymnast <> all (v_open) then
        raise exception '% doesn''t fit this round''s theme: %', (select first_name || ' ' || last_name from public.gymnasts where id = p_gymnast),
            public.round_slot(p_league, public.round_now(p_league)) ->> 'n' using errcode = 'check_violation';
    end if;
end $$;

-- ---------- Rosters: every gymnast has a round ----------

-- Which round each of p_adds would go into once p_drops are gone, or null when they can't all fit. The spots of p_drops go first.
create function public.theme_plan(p_member bigint, p_adds bigint[], p_drops bigint[])
returns int[] language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    v_rounds int[];                 -- the open spots
    v_fits jsonb := '[]';           -- for each open spot, who fits (null: anyone)
    v_owner int[];                  -- for each open spot, which add has it
    v_plan int[] := '{}';
    v_from int[];
    v_queue int[];
    v_seen boolean[];
    v_add int; v_other int; s int; v_at int; v_next int;
    v_not bigint[] := public.theme_not(p_member); v_ids bigint[]; v_pool bigint[]; v_one_each boolean;
    v_spot record; v_late boolean; v_open int; v_least int;
begin
    select x.* into l from public.leagues x join public.league_members m on m.league_id = x.id where m.id = p_member;
    select array_agg(r order by not r = any (dropped), r) into v_rounds
      from generate_series(1, greatest(l.roster_size, jsonb_array_length(l.round_themes))) r, (select coalesce(array_agg(x.round::int) filter (where x.round is not null), '{}') as dropped from public.roster_gymnasts x where x.league_member_id = p_member and x.gymnast_id = any (p_drops)) y
     where not exists (select 1 from public.roster_gymnasts x where x.league_member_id = p_member and x.round = r and x.gymnast_id <> all (p_drops));
    if coalesce(cardinality(v_rounds), 0) < cardinality(p_adds) then return null; end if;
    v_pool := public.theme_pool(l.pool_limit);
    v_one_each := coalesce(public.pool_has(l.pool_limit, 'one_per_school'), false);
    -- One add doesn't need the matching below. Waivers and drafts ask this a lot.
    if cardinality(p_adds) = 1 then
        for v_spot in select x.late, x.theme, array_agg(x.r order by x.r) as at
                   from (select u.r, public.round_slot(l.id, u.r) ->> 't' as theme,
                                not exists (select 1 from public.roster_gymnasts y where y.league_member_id = p_member and y.gymnast_id = any (p_drops) and y.round = u.r) as late
                           from unnest(v_rounds) u(r)) x
                  group by 1, 2 order by 1 loop
            if v_spot.late is distinct from v_late then
                exit when v_at is not null;
                v_late := v_spot.late; v_least := null;
            end if;
            v_open := null;
            if v_spot.theme is not null then
                v_ids := array(select f.id from public.theme_fits(l.id, v_spot.theme) f);
                if public.theme_left(l.id, p_member, v_ids, v_pool, v_one_each, v_not, p_drops) then
                    continue when p_adds[1] <> all (v_ids);
                    v_open := cardinality(v_ids);
                end if;
            end if;
            -- The spot fewest gymnasts fit. One for anyone is kept for last.
            if v_at is null or (v_open is not null and (v_least is null or (v_open, v_spot.at[1]) < (v_least, v_at))) or (v_open is null and v_least is null and v_spot.at[1] < v_at) then
                v_at := v_spot.at[1]; v_least := v_open;
            end if;
        end loop;
        return case when v_at is not null then array[v_at] end;
    end if;
    -- The spots of p_drops first, then the ones fewest gymnasts fit, so a spot for anyone is kept for last.
    select array_agg(x.r order by x.late, cardinality(x.o) nulls last, x.r), jsonb_agg(to_jsonb(x.o) order by x.late, cardinality(x.o) nulls last, x.r) into v_rounds, v_fits
      from (select u.r, t.o,
                   not exists (select 1 from public.roster_gymnasts y where y.league_member_id = p_member and y.gymnast_id = any (p_drops) and y.round = u.r) as late
              from unnest(v_rounds) u(r)
              -- Rounds with the same theme are worked out once.
              join (select f.theme, case when public.theme_left(l.id, p_member, w.ids, v_pool, v_one_each, v_not, p_drops) then w.ids end as o
                      from (select distinct public.round_slot(l.id, r) ->> 't' as theme from unnest(v_rounds) r) f,
                           lateral (select array(select y.id from public.theme_fits(l.id, f.theme) y) as ids offset 0) w) t on t.theme is not distinct from public.round_slot(l.id, u.r) ->> 't') x;
    v_owner := array_fill(null::int, array[cardinality(v_rounds)]);
    -- One gymnast at a time. If the only spots she fits are taken, whoever has one moves to another spot they fit, and so on.
    for a in 1 .. cardinality(p_adds) loop
        v_from := array_fill(null::int, array[cardinality(v_rounds)]);
        v_seen := array_fill(false, array[cardinality(v_rounds)]);
        v_queue := array[a];
        v_at := null;
        while cardinality(v_queue) > 0 and v_at is null loop
            v_add := v_queue[1];
            v_queue := v_queue[2:];
            for s in 1 .. cardinality(v_rounds) loop
                continue when v_seen[s] or not (jsonb_typeof(v_fits -> (s - 1)) = 'null' or v_fits -> (s - 1) @> to_jsonb(p_adds[v_add]));
                v_seen[s] := true;
                v_from[s] := v_add;
                if v_owner[s] is null then v_at := s; exit; end if;
                v_queue := v_queue || v_owner[s];
            end loop;
        end loop;
        if v_at is null then return null; end if;
        while v_at is not null loop
            v_other := v_from[v_at];
            v_next := array_position(v_owner, v_other);
            v_owner[v_at] := v_other;
            if v_next is not null then v_owner[v_next] := null; end if;
            v_at := v_next;
        end loop;
    end loop;
    for a in 1 .. cardinality(p_adds) loop v_plan[a] := v_rounds[array_position(v_owner, a)]; end loop;
    return v_plan;
end $$;

-- Why this team can't make this trade, or null when it can.
create function public.theme_problem(p_member bigint, p_adds bigint[], p_drops bigint[])
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_name text; v_theme text;
begin
    if cardinality(p_adds) = 0 or not exists (select 1 from public.leagues l join public.league_members m on m.league_id = l.id where m.id = p_member and l.round_themes is not null) then return null; end if;
    if public.theme_plan(p_member, p_adds, p_drops) is not null then return null; end if;
    -- Too many gymnasts is for the roster's own rules to say.
    if (select count(*) from public.roster_gymnasts where league_member_id = p_member and gymnast_id <> all (p_drops)) + cardinality(p_adds)
       > (select l.roster_size from public.leagues l join public.league_members m on m.league_id = l.id where m.id = p_member) then return null; end if;
    if cardinality(p_adds) = 1 then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = p_adds[1];
        if cardinality(p_drops) = 1 then
            select public.round_slot(r.league_id, r.round) ->> 'n' into v_theme from public.roster_gymnasts r where r.league_member_id = p_member and r.gymnast_id = p_drops[1];
        end if;
        return v_name || ' doesn''t fit the theme of ' || coalesce('that spot: ' || v_theme, 'an open spot');
    end if;
    return 'Someone in this trade doesn''t fit the theme of the spot she''d take';
end $$;

-- Remembers who takes whose spot, for the inserts that come next. Call it before the drops.
create function public.theme_plan_set(p_member bigint, p_adds bigint[], p_drops bigint[])
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_plan int[];
begin
    if cardinality(p_adds) = 0 or not exists (select 1 from public.leagues l join public.league_members m on m.league_id = l.id where m.id = p_member and l.round_themes is not null) then return; end if;
    v_plan := public.theme_plan(p_member, p_adds, p_drops);
    -- Too many gymnasts is for the roster's own rules to say.
    if v_plan is null and (select count(*) from public.roster_gymnasts where league_member_id = p_member and gymnast_id <> all (p_drops)) + cardinality(p_adds)
                          > (select l.roster_size from public.leagues l join public.league_members m on m.league_id = l.id where m.id = p_member) then return; end if;
    if v_plan is null then raise exception '%.', public.theme_problem(p_member, p_adds, p_drops) using errcode = 'check_violation'; end if;
    perform set_config('gymcord.rounds', (coalesce(nullif(current_setting('gymcord.rounds', true), ''), '{}')::jsonb
        || (select jsonb_object_agg(p_member || ':' || g, v_plan[i]) from unnest(p_adds) with ordinality u(g, i)))::text, true);
end $$;

create function public.guard_round_roster()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_now int;
    v_plan int[];
begin
    new.round := null;
    if not exists (select 1 from public.leagues where id = new.league_id and round_themes is not null)
       -- Saving a new roster order also comes through here as an insert.
       or exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id) then
        return new;
    end if;
    v_now := public.round_now(new.league_id);
    if v_now is null then
        v_now := (nullif(current_setting('gymcord.rounds', true), '')::jsonb ->> (new.league_member_id || ':' || new.gymnast_id))::int;
    end if;
    if v_now is null then
        -- Two adds at the same moment take turns, so they see each other.
        perform 1 from public.league_members where id = new.league_member_id for update;
        v_plan := public.theme_plan(new.league_member_id, array[new.gymnast_id], '{}');
        if v_plan is null and coalesce(current_setting('gymcord.team_back', true), '') = 'on' then
            -- A team that comes back gets everyone it had.
            select min(r) into v_now from generate_series(1, (select roster_size from public.leagues where id = new.league_id)) r
             where not exists (select 1 from public.roster_gymnasts x where x.league_member_id = new.league_member_id and x.round = r);
        elsif v_plan is null and (select count(*) from public.roster_gymnasts where league_member_id = new.league_member_id) < (select roster_size from public.leagues where id = new.league_id) then
            raise exception '%.', coalesce(public.theme_problem(new.league_member_id, array[new.gymnast_id], '{}'), 'She doesn''t fit an open spot') using errcode = 'check_violation';
        else
            v_now := v_plan[1];
        end if;
    end if;
    new.round := v_now;
    return new;
end $$;
create trigger ae_round_theme before insert on public.roster_gymnasts for each row execute function public.guard_round_roster();

-- For the league's pages: who fits each theme, the order they were spun in, and whose spot is which round. Members only.
create function public.round_themes_league(p_league bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
    if not public.may_read_leagues() then raise exception 'Log in first' using errcode = '42501'; end if;
    return (select jsonb_build_object(
                'order', to_jsonb(coalesce(d.theme_order, '{}')),
                'fits', (select coalesce(jsonb_object_agg(t.t, (select coalesce(jsonb_agg(g.id order by g.id), '[]') from public.gymnasts g where g.active and g.id in (select f.id from public.theme_fits(l.id, t.t) f))), '{}')
                           from (select distinct x ->> 't' as t from jsonb_array_elements(l.round_themes) x where x ? 't') t),
                -- Teams that replaced someone in the injury draft can't get her back, so she isn't left for them.
                'gone', (select coalesce(jsonb_agg(jsonb_build_object('has', (select coalesce(jsonb_agg(r.gymnast_id), '[]') from public.roster_gymnasts r where r.league_member_id = x.m), 'ids', x.ids)), '[]')
                           from (select i.league_member_id as m, jsonb_agg(i.gymnast_id) as ids from public.injury_draft_gymnasts i join public.league_members m on m.id = i.league_member_id
                                  where m.league_id = l.id and i.swapped_at is not null and public.swapped_out(i.league_member_id, i.gymnast_id) group by 1) x),
                'rounds', (select coalesce(jsonb_object_agg(r.gymnast_id, r.round), '{}') from public.roster_gymnasts r where r.league_id = l.id and r.round is not null))
              from public.leagues l left join public.live_drafts d on d.league_id = l.id where l.id = p_league and l.round_themes is not null);
end $$;

revoke all on function public.round_slot(bigint, int), public.round_now(bigint), public.round_unspun(bigint), public.live_draft_wheel(public.live_drafts, int), public.theme_fits(bigint, text), public.theme_not(bigint), public.theme_left(bigint, bigint, bigint[], bigint[], boolean, bigint[], bigint[]), public.theme_pool(text),
    public.round_open(bigint, bigint, int, bigint[]), public.guard_round_themes(), public.live_draft_draw_theme(bigint), public.live_draft_spin_theme(bigint, int, int, int), public.round_check_pick(bigint, bigint, bigint),
    public.theme_plan(bigint, bigint[], bigint[]), public.theme_problem(bigint, bigint[], bigint[]), public.theme_plan_set(bigint, bigint[], bigint[]), public.guard_round_roster(), public.round_themes_league(bigint)
    from public, anon, authenticated;
grant execute on function public.live_draft_spin_theme(bigint, int, int, int), public.round_themes_league(bigint) to authenticated;

-- ---------- The draft ----------

select pg_temp.edit('public.live_draft_begin(bigint)', 'wheel = l.draft_wheel,', 'wheel = l.draft_wheel, theme_order = ''{}'', theme_at = null,');
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'wheel = null,', 'wheel = null, theme_order = ''{}'', theme_at = null,');

-- Whoever is on this wheel also has to fit the round.
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', '    select g.id, g.ncaa_team_id, g.injury_status', '    , t as materialized (select public.round_open(p_league, p_team, public.round_now(p_league)) as ids)
    select g.id, g.ncaa_team_id, g.injury_status');
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', '      from public.gymnasts g, l
     where g.active', '      from public.gymnasts g, l
     where g.active and ((select t.ids from t) is null or g.id = any (array(select unnest(t.ids) from t)))');
select pg_temp.edit('public.live_draft_draw(bigint, boolean)', '    v_team := public.live_draft_team(d, d.n);', '    d.wheel := public.live_draft_wheel(d, d.n);
    v_team := public.live_draft_team(d, d.n);');
select pg_temp.edit('public.live_draft_spin(bigint, integer, integer, integer)', '    if d.wheel is null then', '    if public.round_unspun(p_league) then raise exception ''Spin for this round''''s theme first'' using errcode = ''check_violation''; end if;
    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel is null then');
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    if d.wheel = ''gymnast'' then', '    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel = ''gymnast'' then');
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    perform public.every_team_check_pick(', '    perform public.round_check_pick(p_league, v_team, p_gymnast);
    perform public.every_team_check_pick(');
select pg_temp.edit('public.live_draft_undo(bigint, integer)', 'if d.wheel = ''gymnast'' then', 'if d.n > 0 and public.live_draft_wheel(d, d.n - 1) = ''gymnast'' then');

-- Out of time: the site spins for the theme too.
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_on boolean;', '    v_on boolean;
    v_theme boolean;');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    if d.wheel is not null and exists', '    v_theme := public.live_draft_draw_theme(p_league);
    v_open := coalesce(v_open, public.round_open(p_league, v_team, public.round_now(p_league)));
    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel is not null and exists');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'order by (g.injury_status = ''healthy'') desc,', 'order by (g.injury_status = ''healthy'') desc, case when v_open is not null then g.injury_status = ''long_term'' end,');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    if v_spin.gymnast_id is not null then', '    if v_spin.gymnast_id is not null or v_theme then');

-- An autodraft goes round by round. The rounds after the last one don't pick anyone.
select pg_temp.edit('public.run_autodraft_internal(bigint)', '            v_open := public.every_team_open(p_league, v_member);', '            v_open := coalesce(public.every_team_open(p_league, v_member), public.round_open(p_league, v_member, v_round));');
select pg_temp.edit('public.run_autodraft_internal(bigint)', 'order by (g.injury_status = ''healthy'') desc,', 'order by (g.injury_status = ''healthy'') desc, case when v_open is not null then g.injury_status = ''long_term'' end,');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '            insert into public.roster_gymnasts', '            if v_league.round_themes is not null then
                perform set_config(''gymcord.rounds'', jsonb_build_object(v_member || '':'' || v_pick, least(v_round, v_league.roster_size))::text, true);
            end if;
            insert into public.roster_gymnasts');

select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', 'then l.draft_wheel else d.wheel end,', 'then l.draft_wheel else public.live_draft_wheel(d, least(d.n, cardinality(d.team_ids) * d.rounds - 1)) end,
        ''theme_order'', case when l.themes_spun then to_jsonb(coalesce(d.theme_order, ''{}'')) end,
        ''theme_ago'', case when l.themes_spun then greatest(0, floor(extract(epoch from clock_timestamp() - d.theme_at) * 1000)) end,');
select pg_temp.edit('public.draft_watch(text, integer, integer)', 'then l.draft_wheel else d.wheel end,', 'then l.draft_wheel else public.live_draft_wheel(d, least(d.n, cardinality(d.team_ids) * d.rounds - 1)) end,
        ''theme_order'', case when l.themes_spun then to_jsonb(coalesce(d.theme_order, ''{}'')) end,
        ''theme_ago'', case when l.themes_spun then greatest(0, floor(extract(epoch from clock_timestamp() - d.theme_at) * 1000)) end,');
select pg_temp.edit('public.draft_watch(text, integer, integer)', '''hard_mode'', l.hard_mode,', '''hard_mode'', l.hard_mode, ''round_themes'', l.round_themes, ''themes_spun'', l.themes_spun, ''draft_wheel'', l.draft_wheel,');

select pg_temp.edit('public.slow_draft_next_message(bigint)', '''wheel'', d.wheel,', '''wheel'', case when d.phase = ''live'' then public.live_draft_wheel(d, d.n) else d.wheel end,
        ''theme'', case when d.phase = ''live'' then public.round_slot(p_league, public.round_now(p_league)) ->> ''n'' end, ''spin_theme'', public.round_unspun(p_league),');
select pg_temp.edit('public.slow_draft_next_message(bigint)', '''spun'', (select', '''wheel'', public.live_draft_wheel(d, p.n), ''spun'', (select');

-- ---------- After the draft ----------

select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', '        return ''The roster would have more than '' || v_size || '' gymnasts'';
    end if;', '        return ''The roster would have more than '' || v_size || '' gymnasts'';
    end if;
    declare v_theme text := public.theme_problem(p_member, p_add, p_drop);
    begin
        if v_theme is not null then return v_theme; end if;
    end;');
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', '    foreach g in array r.drop_ids loop', '    perform public.theme_plan_set(r.league_member_id, r.add_ids, r.drop_ids);
    foreach g in array r.drop_ids loop');
select pg_temp.edit('public.validate_waiver_claim()', '        select count(*) into v_pending', '        if v_league.round_themes is not null and (tg_op = ''INSERT'' or (new.add_gymnast_id, new.drop_gymnast_id) is distinct from (old.add_gymnast_id, old.drop_gymnast_id)) then
            declare v_theme text := public.theme_problem(new.league_member_id, array[new.add_gymnast_id], array_remove(array[new.drop_gymnast_id], null));
            begin
                if v_theme is not null then raise exception ''%.'', v_theme using errcode = ''check_violation''; end if;
            end;
        end if;
        select count(*) into v_pending');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', '                if public.same_school_teammate(', '                declare v_theme text := public.theme_problem(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null));
                begin
                    if v_theme is not null then
                        update public.waiver_claims set status = ''invalid'', result_note = v_theme, run_id = v_run where id = c.id;
                        v_failed := v_failed + 1;
                        continue;
                    end if;
                end;
                if public.same_school_teammate(');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', '                insert into public.league_transactions', '                perform public.theme_plan_set(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null));
                insert into public.league_transactions');
select pg_temp.edit('public.run_injury_draft(bigint)', '                        delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;', '                        perform public.theme_plan_set(v_member, array[c.add_gymnast_id], array[c.drop_gymnast_id]);
                        delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;');
select pg_temp.edit('public.partner_swap_problem(bigint, bigint, bigint, bigint)', '    return coalesce(', '    return coalesce(public.theme_problem(p_from, array[p_get], array[p_give]), public.theme_problem(p_to, array[p_give], array[p_get]), ');
select pg_temp.edit('public.do_partner_swap(bigint, bigint, bigint, bigint, bigint)', '    delete from public.roster_gymnasts where league_member_id = p_from', '    perform public.theme_plan_set(p_from, array[p_get], array[p_give]);
    perform public.theme_plan_set(p_to, array[p_give], array[p_get]);
    delete from public.roster_gymnasts where league_member_id = p_from');
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', '    v_tx := public.begin_roster_tx(', '    if v_league.round_themes is not null then
        perform public.theme_plan_set(x.team, x.adds, coalesce((select array_agg((y ->> ''gymnast_id'')::bigint) from jsonb_array_elements(p_moves) y where nullif(y ->> ''from_member_id'', '''')::bigint = x.team), ''{}''))
           from (select nullif(y ->> ''to_member_id'', '''')::bigint as team, array_agg((y ->> ''gymnast_id'')::bigint) as adds from jsonb_array_elements(p_moves) y group by 1) x
          where x.team in (select id from public.league_members where league_id = p_league);
    end if;
    v_tx := public.begin_roster_tx(');

select pg_temp.edit('public.update_league_settings(bigint, jsonb)', '        hard_mode = coalesce((', '        round_themes = case when p_patch ? ''round_themes'' then nullif(p_patch -> ''round_themes'', ''null'') else round_themes end,
        themes_spun = coalesce((p_patch->>''themes_spun'')::boolean, themes_spun),
        hard_mode = coalesce((');
-- A team that's removed and comes back has everyone in the same round as before.
alter table public.removed_teams add column rounds smallint[];
select pg_temp.edit('public.host_remove_team(bigint)', '    v_out boolean;', '    v_out boolean;
    v_rounds smallint[];');
select pg_temp.edit('public.host_remove_team(bigint)', 'select coalesce(array_agg(gymnast_id order by sort_order nulls last, id), ''{}'') into v_ids from', 'select coalesce(array_agg(gymnast_id order by sort_order nulls last, id), ''{}''), array_agg(round order by sort_order nulls last, id) into v_ids, v_rounds from');
select pg_temp.edit('public.host_remove_team(bigint)', 'gymnast_ids, removed_by)', 'gymnast_ids, rounds, removed_by)');
select pg_temp.edit('public.host_remove_team(bigint)', 'm.team_name, v_ids, auth.uid());', 'm.team_name, v_ids, v_rounds, auth.uid());');
select pg_temp.edit('public.remove_inactive_team(bigint)', '    v_ids bigint[];', '    v_ids bigint[];
    v_rounds smallint[];');
select pg_temp.edit('public.remove_inactive_team(bigint)', 'select array_agg(gymnast_id order by sort_order nulls last, id) into v_ids from', 'select array_agg(gymnast_id order by sort_order nulls last, id), array_agg(round order by sort_order nulls last, id) into v_ids, v_rounds from');
select pg_temp.edit('public.remove_inactive_team(bigint)', 'team_name, gymnast_ids)', 'team_name, gymnast_ids, rounds)');
select pg_temp.edit('public.remove_inactive_team(bigint)', 'v.team_name, v_ids);', 'v.team_name, v_ids, v_rounds);');
select pg_temp.edit('public.restore_removed_team(bigint)', '    perform set_config(''gymcord.team_back'', ''on'', true);', '    perform set_config(''gymcord.team_back'', ''on'', true);
    perform set_config(''gymcord.rounds'', (select coalesce(jsonb_object_agg(t.league_member_id || '':'' || u.g, u.r), ''{}'')::text from unnest(t.gymnast_ids, t.rounds) u(g, r)
        where u.r is not null and not exists (select 1 from public.roster_gymnasts x where x.league_member_id = t.league_member_id and x.round = u.r)), true);');

-- Themes can hold long lists of names, so History only says that they changed.
select pg_temp.edit('public.log_league_rules()', 'when k = ''other_trade_rules'' then', 'when k in (''other_trade_rules'', ''round_themes'') then');
select pg_temp.edit('public.log_league_rules()', '''every_team'', ''format''', '''every_team'', ''round_themes'', ''themes_spun'', ''format''');
notify pgrst, 'reload schema';
commit;
