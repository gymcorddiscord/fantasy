-- Spin for your own theme: every player spins on every turn, for a theme only they get, and then picks anyone who fits it.
--
--   * leagues.themes_own: the rows of round_themes are on each team's own wheel. Every team gets each row once, in its own order,
--     so they all end up with the same themes. themes_spun is the other one, with one spin a round that everyone shares.
--   * live_drafts.theme_order then has a row for each PICK (counting from 0), not for each round. Undoing a pick doesn't change it.
--   * roster_gymnasts.round is the ROW she was picked for, not the round of the draft. Every team has each row once, so after the
--     draft it works like themes the host put in order: waivers, trades, swaps, host moves and the injury draft need no changes.
--   * A team's last theme isn't spun, because it's the only one left. It's there when their turn starts.
--
-- Needs 20270423_hold_to_spin and 20270429_theme_said_once. Nothing changes for other leagues. Run it while no live draft is running, before the site and the bot. Slow drafts can go on.
-- Undo: 20270501_own_themes_UNDO.sql.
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

alter table public.leagues add column themes_own boolean default false;   -- it can be null, so league copies from before this still restore
grant select (themes_own) on public.leagues to anon, authenticated;
grant insert (themes_own) on public.leagues to authenticated;   -- changing it goes through update_league_settings()

-- The rows the team of pick p_n hasn't had, counting from 0. Takes the draft as it is, because the trigger below asks before it's saved.
create function public.own_themes_left(d public.live_drafts, p_n int)
returns bigint[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select array_agg(i - 1 order by i) from public.leagues l, jsonb_array_elements(l.round_themes) with ordinality e(x, i)
     where l.id = d.league_id
       and not exists (select 1 from generate_subscripts(d.theme_order, 1) k
                        where d.theme_order[k] = i - 1 and public.live_draft_team(d, k - 1) = public.live_draft_team(d, p_n))
$$;

-- Saves a row for pick p_n. A turn nobody took, like one of a removed team, stays empty.
create function public.own_theme_at(p_order int[], p_n int, p_row int)
returns int[] language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
begin
    p_order := coalesce(p_order, '{}');
    -- Filled up from the start, because an array that begins later reads as if it began here.
    if cardinality(p_order) < p_n then p_order := p_order || array_fill(null::int, array[p_n - cardinality(p_order)]); end if;
    p_order[p_n + 1] := p_row;
    return p_order;
end $$;

-- Every place on the wheel is as likely, wherever it was let go. wheel_luck() only reaches about two thirds of a small wheel, so with
-- a spin on every turn a script that times the hold could get scarce themes early.
create function public.own_theme_luck(p_size int)
returns int language sql volatile set search_path to 'public', 'pg_temp' as $$
    select (('x' || substr(md5(gen_random_uuid()::text), 1, 15))::bit(60)::bigint % w)::int - (w - 1) / 2 from (select greatest(p_size, 1) w) x
$$;

-- A wheel with one theme isn't worth spinning.
create function public.own_theme_last()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_left bigint[];
begin
    if new.phase = 'live' and cardinality(new.team_ids) > 0 and new.n < cardinality(new.team_ids) * new.rounds and new.theme_order[new.n + 1] is null
       and exists (select 1 from public.leagues where id = new.league_id and themes_own) then
        v_left := public.own_themes_left(new, new.n);
        if cardinality(v_left) = 1 then
            new.theme_order := public.own_theme_at(new.theme_order, new.n, v_left[1]::int);
            -- Long ago, so no page plays a spin for it.
            new.theme_at := clock_timestamp() - interval '1 hour';
            new.theme_spin := null;
        end if;
    end if;
    return new;
end $$;
create trigger live_drafts_own_theme_last before update of n, phase on public.live_drafts for each row execute function public.own_theme_last();

revoke all on function public.own_themes_left(public.live_drafts, int), public.own_theme_at(int[], int, int), public.own_theme_luck(int), public.own_theme_last() from public, anon, authenticated;

select pg_temp.edit('public.live_draft_hold(bigint, integer, boolean)', $e$values (p_league, d.n, p_theme, h.ring, cardinality(v_choices), public.wheel_luck(cardinality(h.ring)))$e$, $e$values (p_league, d.n, p_theme, h.ring, cardinality(v_choices), case when p_theme and (select l.themes_own from public.leagues l where l.id = p_league) then public.own_theme_luck(cardinality(h.ring)) else public.wheel_luck(cardinality(h.ring)) end)$e$);
select pg_temp.edit('public.round_now(bigint)', $e$select d.n / cardinality(d.team_ids) + 1 from public.live_drafts d where$e$, $e$select case when (select l.themes_own from public.leagues l where l.id = p_league) then d.theme_order[d.n + 1] + 1 else d.n / cardinality(d.team_ids) + 1 end from public.live_drafts d where$e$);
select pg_temp.edit('public.round_unspun(bigint)', $e$select l.themes_spun and l.round_themes is not null and cardinality(d.theme_order) < d.n / cardinality(d.team_ids) + 1$e$, $e$select l.round_themes is not null and case when l.themes_own then d.theme_order[d.n + 1] is null else l.themes_spun and cardinality(d.theme_order) < d.n / cardinality(d.team_ids) + 1 end$e$);
select pg_temp.edit('public.themes_left(bigint)', $e$    select array_agg(i - 1) from public.leagues l, public.live_drafts d, jsonb_array_elements(l.round_themes) with ordinality e(x, i)
     where l.id = p_league and d.league_id = p_league and (i - 1)::int <> all (d.theme_order)$e$, $e$    select case when l.themes_own then public.own_themes_left(d, d.n)
                else (select array_agg(i - 1) from jsonb_array_elements(l.round_themes) with ordinality e(x, i) where (i - 1)::int <> all (d.theme_order)) end
      from public.leagues l join public.live_drafts d on d.league_id = l.id where l.id = p_league$e$);
select pg_temp.edit('public.live_draft_draw_theme(bigint, integer)', $e$set theme_order = theme_order || r.won::int,$e$, $e$set theme_order = case when (select l.themes_own from public.leagues l where l.id = p_league) then public.own_theme_at(theme_order, n, r.won::int) else theme_order || r.won::int end,$e$);
select pg_temp.edit('public.guard_round_themes()', $e$or new.themes_spun is distinct from old.themes_spun;$e$, $e$or new.themes_spun is distinct from old.themes_spun or coalesce(new.themes_own, false) is distinct from coalesce(old.themes_own, false);$e$);
select pg_temp.edit('public.guard_round_themes()', $e$        new.themes_spun := false;$e$, $e$        new.themes_spun := false;
        new.themes_own := false;$e$);
select pg_temp.edit('public.guard_round_themes()', $e$    if new.themes_spun and new.draft_style <> 'live' then$e$, $e$    if new.themes_own and (new.themes_spun or new.draft_wheel is not null) then
        raise exception 'Players can spin for a theme, a school or a gymnast, not more than one' using errcode = 'check_violation';
    end if;
    if (new.themes_spun or new.themes_own) and new.draft_style <> 'live' then$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$case when l.themes_spun then to_jsonb(coalesce(d.theme_order, '{}')) end$e$, $e$case when l.themes_spun or l.themes_own then to_jsonb(coalesce(d.theme_order, '{}')) end$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$case when l.themes_spun and cardinality(d.theme_order) > 0$e$, $e$case when (l.themes_spun or l.themes_own) and cardinality(d.theme_order) > 0$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$'theme_ago', case when l.themes_spun then$e$, $e$'theme_ago', case when l.themes_spun or l.themes_own then$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$case when l.themes_spun then to_jsonb(coalesce(d.theme_order, '{}')) end$e$, $e$case when l.themes_spun or l.themes_own then to_jsonb(coalesce(d.theme_order, '{}')) end$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$case when l.themes_spun and cardinality(d.theme_order) > 0$e$, $e$case when (l.themes_spun or l.themes_own) and cardinality(d.theme_order) > 0$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$'theme_ago', case when l.themes_spun then$e$, $e$'theme_ago', case when l.themes_spun or l.themes_own then$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$'themes_spun', l.themes_spun,$e$, $e$'themes_spun', l.themes_spun, 'themes_own', l.themes_own,$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$d.phase = 'live' and v_kind = 'turn' and
                          case when (select l.themes_spun$e$, $e$d.phase = 'live' and v_kind = 'turn' and
                          case when (select l.themes_own from public.leagues l where l.id = p_league) then not public.round_unspun(p_league) when (select l.themes_spun$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$then public.round_slot(p_league, public.round_now(p_league)) ->> 'n' end, 'spin_theme',$e$, $e$then coalesce(public.round_slot(p_league, public.round_now(p_league)) ->> 'n', case when (select l.themes_own from public.leagues l where l.id = p_league) then 'Anyone' end) end, 'spin_theme',$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$'spin_theme', public.round_unspun(p_league),$e$, $e$'spin_theme', public.round_unspun(p_league), 'own_themes', coalesce((select l.themes_own from public.leagues l where l.id = p_league), false),$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$'wheel', public.live_draft_wheel(d, p.n), 'spun_theme',$e$, $e$'wheel', public.live_draft_wheel(d, p.n), 'n', p.n, 'theme', case when (select l.themes_own from public.leagues l where l.id = p_league) and d.theme_order[p.n + 1] is not null then coalesce(public.round_slot(p_league, d.theme_order[p.n + 1] + 1) ->> 'n', 'Anyone') end, 'spun_theme',$e$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $e$        themes_spun = coalesce((p_patch->>'themes_spun')::boolean, themes_spun),$e$, $e$        themes_spun = coalesce((p_patch->>'themes_spun')::boolean, themes_spun),
        themes_own = coalesce((p_patch->>'themes_own')::boolean, themes_own),$e$);
select pg_temp.edit('public.log_league_rules()', $e$'themes_spun',$e$, $e$'themes_spun', 'themes_own',$e$);
select pg_temp.edit('public.round_check_pick(bigint, bigint, bigint)', $e$raise exception 'Spin for this round''s theme first. If you don''t see the wheel, refresh the page.' using$e$, $e$raise exception 'Spin for % theme first. If you don''t see the wheel, refresh the page.', case when (select l.themes_own from public.leagues l where l.id = p_league) then 'a' else 'this round''s' end using$e$);
select pg_temp.edit('public.round_check_pick(bigint, bigint, bigint)', $e$raise exception '% doesn''t fit this round''s theme: %', (select first_name || ' ' || last_name from public.gymnasts where id = p_gymnast),$e$, $e$raise exception '% doesn''t fit % theme: %', (select first_name || ' ' || last_name from public.gymnasts where id = p_gymnast), case when (select l.themes_own from public.leagues l where l.id = p_league) then 'your' else 'this round''s' end,$e$);
select pg_temp.edit('public.live_draft_spinner(bigint, integer, boolean)', $e$raise exception 'Spin for this round''s theme first' using$e$, $e$raise exception 'Spin for % theme first', case when (select l.themes_own from public.leagues l where l.id = p_league) then 'a' else 'this round''s' end using$e$);
select pg_temp.edit('public.draft_reminders_claim()', $e$'wheel', (select draft_wheel from public.leagues where id = r.league_id), 'test',$e$, $e$'wheel', (select draft_wheel from public.leagues where id = r.league_id), 'themes_own', (select themes_own from public.leagues where id = r.league_id), 'test',$e$);
notify pgrst, 'reload schema';
commit;
