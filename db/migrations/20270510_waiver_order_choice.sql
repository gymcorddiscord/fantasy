-- Who goes first in waivers each week (v0.3.335):
--   leagues.waiver_first   'snake'      reverse draft order, and the order flips every week
--                          'rotating'   reverse draft order, and whoever went first moves to the back every week
--                          'standings'  the lowest season total goes first, as before
-- waiver_priority stays: how the rounds within one run go.
-- Nothing changes for leagues that exist: they, and leagues made on the site before this version, get 'standings'. New leagues get theirs from the form.
-- Weeks count from the league's first waiver week, by the time a run was due, so a run that's late or started early by the host still gets its own week.
-- Goes before the site and the bot. Undo: 20270510_waiver_order_choice_UNDO.sql.
begin;
set local lock_timeout = '3s';
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.leagues
    add column waiver_first text default 'standings',   -- null, as in an older league copy that's put back, means the same
    add constraint leagues_waiver_first_check check (waiver_first in ('snake', 'rotating', 'standings'));
grant select (waiver_first) on public.leagues to anon, authenticated;   -- changing it goes through update_league_settings()

-- The order by season total, just as it was.
select pg_temp.edit('public.waiver_base_order(bigint)', 'FUNCTION public.waiver_base_order(', 'FUNCTION public.waiver_standings_order(');
revoke all on function public.waiver_standings_order(bigint) from public, anon, authenticated;

-- The order for a run that's due at p_at.
create function public.waiver_order_at(p_league bigint, p_at timestamptz)
returns bigint[] language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    v_ids bigint[];
    v_turn int;
    n int;
begin
    select * into l from public.leagues where id = p_league;
    if coalesce(l.waiver_first, 'standings') = 'standings' then return public.waiver_standings_order(p_league); end if;
    -- Reverse draft order. A team without a spot joined after the draft, so it counts as the last to draft.
    select coalesce(array_agg(m.id order by coalesce(m.draft_position, 100000) desc, m.id desc), '{}') into v_ids
      from public.league_members m
     where m.league_id = p_league and m.is_playing and not public.team_is_removed(m.id) and (auth.uid() is null or (select public.may_read_leagues()));
    n := cardinality(v_ids);
    -- The week whose lock comes next, as in current_lineup_week(), less the league's first waiver week. Until then it's 0.
    v_turn := greatest(0, floor(extract(epoch from (coalesce(p_at, public.app_now()) - public.lineup_lock_at(public.current_season(), 1))) / (7 * 86400))::int + 2 - coalesce(l.waiver_start_week, 2));
    if n < 2 then return v_ids; end if;
    if l.waiver_first = 'rotating' then return public.waiver_round_order(v_ids, 'reverse_rotating', v_turn + 1); end if;
    return public.waiver_round_order(v_ids, 'reverse_snake', v_turn + 1);
end $$;
revoke all on function public.waiver_order_at(bigint, timestamptz) from public, anon, authenticated;

-- When the run that comes next is due. One that's due and hasn't run yet still comes first, as in process_due_waivers().
create function public.waiver_due_at(p_league bigint)
returns timestamptz language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when s.at >= public.waivers_open_at(l.id) and s.at >= now() - interval '3 days' and s.at >= l.waiver_schedule_set_at
                     and not exists (select 1 from public.waiver_runs w where w.league_id = l.id and w.scheduled_for = s.at) then s.at
                else public.next_waiver_run(l.id) end
      from public.leagues l cross join lateral (select public.waiver_slot(l.waiver_process_day, now(), false) as at) s
     where l.id = p_league and l.trade_mode = 'waiver'
$$;
revoke all on function public.waiver_due_at(bigint) from public, anon, authenticated;

-- What the Trades page shows: the order for the next run.
create or replace function public.waiver_base_order(p_league bigint)
returns bigint[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select public.waiver_order_at(p_league, public.waiver_due_at(p_league))
$$;

select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', 'v_base := public.waiver_base_order(p_league);',
                    'v_base := public.waiver_order_at(p_league, coalesce(p_scheduled_for, public.waiver_due_at(p_league)));');
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$        waiver_priority = coalesce(p_patch->>'waiver_priority', waiver_priority),$a$,
$b$        waiver_priority = coalesce(p_patch->>'waiver_priority', waiver_priority),
        waiver_first = coalesce(p_patch->>'waiver_first', waiver_first),$b$);
select pg_temp.edit('public.log_league_rules()', $a$'waiver_process_day', 'waiver_priority',$a$, $b$'waiver_process_day', 'waiver_first', 'waiver_priority',$b$);
commit;
