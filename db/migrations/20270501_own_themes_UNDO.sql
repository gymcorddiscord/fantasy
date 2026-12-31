-- Takes back 20270501_own_themes.sql. Put the site and the bot back first. A league where players spin for their own themes keeps the themes,
-- as rounds in the host's order, and that's what its trades follow already. It stops if one of those is drafting now.
begin;
set local lock_timeout = '3s';
-- First, so no draft can start between the checks below and the end.
lock table public.leagues, public.live_drafts in access exclusive mode;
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

do $$ begin
    if exists (select 1 from public.live_drafts d join public.leagues l on l.id = d.league_id where d.phase = 'live' and l.themes_own) then
        raise exception 'A league is drafting with its own themes. Nothing was changed.';
    end if;
end $$;

select pg_temp.edit('public.live_draft_hold(bigint, integer, boolean)', $e$values (p_league, d.n, p_theme, h.ring, cardinality(v_choices), case when p_theme and (select l.themes_own from public.leagues l where l.id = p_league) then public.own_theme_luck(cardinality(h.ring)) else public.wheel_luck(cardinality(h.ring)) end)$e$, $e$values (p_league, d.n, p_theme, h.ring, cardinality(v_choices), public.wheel_luck(cardinality(h.ring)))$e$);
select pg_temp.edit('public.draft_reminders_claim()', $e$'wheel', (select draft_wheel from public.leagues where id = r.league_id), 'themes_own', (select themes_own from public.leagues where id = r.league_id), 'test',$e$, $e$'wheel', (select draft_wheel from public.leagues where id = r.league_id), 'test',$e$);
select pg_temp.edit('public.live_draft_spinner(bigint, integer, boolean)', $e$raise exception 'Spin for % theme first', case when (select l.themes_own from public.leagues l where l.id = p_league) then 'a' else 'this round''s' end using$e$, $e$raise exception 'Spin for this round''s theme first' using$e$);
select pg_temp.edit('public.round_check_pick(bigint, bigint, bigint)', $e$raise exception '% doesn''t fit % theme: %', (select first_name || ' ' || last_name from public.gymnasts where id = p_gymnast), case when (select l.themes_own from public.leagues l where l.id = p_league) then 'your' else 'this round''s' end,$e$, $e$raise exception '% doesn''t fit this round''s theme: %', (select first_name || ' ' || last_name from public.gymnasts where id = p_gymnast),$e$);
select pg_temp.edit('public.round_check_pick(bigint, bigint, bigint)', $e$raise exception 'Spin for % theme first. If you don''t see the wheel, refresh the page.', case when (select l.themes_own from public.leagues l where l.id = p_league) then 'a' else 'this round''s' end using$e$, $e$raise exception 'Spin for this round''s theme first. If you don''t see the wheel, refresh the page.' using$e$);
select pg_temp.edit('public.log_league_rules()', $e$'themes_spun', 'themes_own',$e$, $e$'themes_spun',$e$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $e$        themes_spun = coalesce((p_patch->>'themes_spun')::boolean, themes_spun),
        themes_own = coalesce((p_patch->>'themes_own')::boolean, themes_own),$e$, $e$        themes_spun = coalesce((p_patch->>'themes_spun')::boolean, themes_spun),$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$d.phase = 'live' and v_kind = 'turn' and
                          case when (select l.themes_own from public.leagues l where l.id = p_league) then not public.round_unspun(p_league) when (select l.themes_spun$e$, $e$d.phase = 'live' and v_kind = 'turn' and
                          case when (select l.themes_spun$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$then coalesce(public.round_slot(p_league, public.round_now(p_league)) ->> 'n', case when (select l.themes_own from public.leagues l where l.id = p_league) then 'Anyone' end) end, 'spin_theme',$e$, $e$then public.round_slot(p_league, public.round_now(p_league)) ->> 'n' end, 'spin_theme',$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$'wheel', public.live_draft_wheel(d, p.n), 'n', p.n, 'theme', case when (select l.themes_own from public.leagues l where l.id = p_league) and d.theme_order[p.n + 1] is not null then coalesce(public.round_slot(p_league, d.theme_order[p.n + 1] + 1) ->> 'n', 'Anyone') end, 'spun_theme',$e$, $e$'wheel', public.live_draft_wheel(d, p.n), 'spun_theme',$e$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $e$'spin_theme', public.round_unspun(p_league), 'own_themes', coalesce((select l.themes_own from public.leagues l where l.id = p_league), false),$e$, $e$'spin_theme', public.round_unspun(p_league),$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$'themes_spun', l.themes_spun, 'themes_own', l.themes_own,$e$, $e$'themes_spun', l.themes_spun,$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$'theme_ago', case when l.themes_spun or l.themes_own then$e$, $e$'theme_ago', case when l.themes_spun then$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$case when (l.themes_spun or l.themes_own) and cardinality(d.theme_order) > 0$e$, $e$case when l.themes_spun and cardinality(d.theme_order) > 0$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$case when l.themes_spun or l.themes_own then to_jsonb(coalesce(d.theme_order, '{}')) end$e$, $e$case when l.themes_spun then to_jsonb(coalesce(d.theme_order, '{}')) end$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$'theme_ago', case when l.themes_spun or l.themes_own then$e$, $e$'theme_ago', case when l.themes_spun then$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$case when (l.themes_spun or l.themes_own) and cardinality(d.theme_order) > 0$e$, $e$case when l.themes_spun and cardinality(d.theme_order) > 0$e$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$case when l.themes_spun or l.themes_own then to_jsonb(coalesce(d.theme_order, '{}')) end$e$, $e$case when l.themes_spun then to_jsonb(coalesce(d.theme_order, '{}')) end$e$);
select pg_temp.edit('public.guard_round_themes()', $e$    if new.themes_own and (new.themes_spun or new.draft_wheel is not null) then
        raise exception 'Players can spin for a theme, a school or a gymnast, not more than one' using errcode = 'check_violation';
    end if;
    if (new.themes_spun or new.themes_own) and new.draft_style <> 'live' then$e$, $e$    if new.themes_spun and new.draft_style <> 'live' then$e$);
select pg_temp.edit('public.guard_round_themes()', $e$        new.themes_spun := false;
        new.themes_own := false;$e$, $e$        new.themes_spun := false;$e$);
select pg_temp.edit('public.guard_round_themes()', $e$or new.themes_spun is distinct from old.themes_spun or coalesce(new.themes_own, false) is distinct from coalesce(old.themes_own, false);$e$, $e$or new.themes_spun is distinct from old.themes_spun;$e$);
select pg_temp.edit('public.live_draft_draw_theme(bigint, integer)', $e$set theme_order = case when (select l.themes_own from public.leagues l where l.id = p_league) then public.own_theme_at(theme_order, n, r.won::int) else theme_order || r.won::int end,$e$, $e$set theme_order = theme_order || r.won::int,$e$);
select pg_temp.edit('public.themes_left(bigint)', $e$    select case when l.themes_own then public.own_themes_left(d, d.n)
                else (select array_agg(i - 1) from jsonb_array_elements(l.round_themes) with ordinality e(x, i) where (i - 1)::int <> all (d.theme_order)) end
      from public.leagues l join public.live_drafts d on d.league_id = l.id where l.id = p_league$e$, $e$    select array_agg(i - 1) from public.leagues l, public.live_drafts d, jsonb_array_elements(l.round_themes) with ordinality e(x, i)
     where l.id = p_league and d.league_id = p_league and (i - 1)::int <> all (d.theme_order)$e$);
select pg_temp.edit('public.round_unspun(bigint)', $e$select l.round_themes is not null and case when l.themes_own then d.theme_order[d.n + 1] is null else l.themes_spun and cardinality(d.theme_order) < d.n / cardinality(d.team_ids) + 1 end$e$, $e$select l.themes_spun and l.round_themes is not null and cardinality(d.theme_order) < d.n / cardinality(d.team_ids) + 1$e$);
select pg_temp.edit('public.round_now(bigint)', $e$select case when (select l.themes_own from public.leagues l where l.id = p_league) then d.theme_order[d.n + 1] + 1 else d.n / cardinality(d.team_ids) + 1 end from public.live_drafts d where$e$, $e$select d.n / cardinality(d.team_ids) + 1 from public.live_drafts d where$e$);
drop trigger live_drafts_own_theme_last on public.live_drafts;
drop function public.own_theme_last(), public.own_theme_luck(int), public.own_theme_at(int[], int, int), public.own_themes_left(public.live_drafts, int);
alter table public.leagues drop column themes_own;
notify pgrst, 'reload schema';
commit;
