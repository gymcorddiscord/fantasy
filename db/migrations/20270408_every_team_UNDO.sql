-- Takes back 20270408_every_team.sql. Put the site back first. Teams keep everyone they drafted, and the lists of what every team needs are gone.
-- Run it while no live draft is running.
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

select pg_temp.edit('league_backups.tables()', $e$(12, 'live_drafts', 'league_id = $1'),
           (23, 'every_team_lists', 'league_id = $1'),$e$, $e$(12, 'live_drafts', 'league_id = $1'),$e$);
select pg_temp.edit('public.log_league_rules()', $e$'hard_mode', 'every_team', 'format'$e$, $e$'hard_mode', 'format'$e$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $e$        every_team = case when p_patch ? 'every_team' then case when jsonb_typeof(p_patch -> 'every_team') = 'array' and p_patch -> 'every_team' <> '[]' then array(select jsonb_array_elements_text(p_patch -> 'every_team')) end else every_team end,
        hard_mode = coalesce(($e$, '        hard_mode = coalesce((');
select pg_temp.edit('public.partner_swap_problem(bigint, bigint, bigint, bigint)', '    return coalesce(public.every_team_problem(p_from, array[p_get], array[p_give]), public.every_team_problem(p_to, array[p_give], array[p_get]));', '    return null;');
select pg_temp.edit('public.run_injury_draft(bigint)', $e$                    v_note := 'The gymnast you meant to drop already left your roster';
                elsif public.every_team_problem(v_member, array[c.add_gymnast_id], array[c.drop_gymnast_id]) is not null then
                    v_note := public.every_team_problem(v_member, array[c.add_gymnast_id], array[c.drop_gymnast_id]);
                else$e$, $e$                    v_note := 'The gymnast you meant to drop already left your roster';
                else$e$);
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', '    if public.every_team_problem(p_member, p_add, p_drop) is not null then return public.every_team_problem(p_member, p_add, p_drop); end if;
    select count(*) into v_n from', '    select count(*) into v_n from');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $e$                if public.every_team_problem(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null)) is not null then
                    update public.waiver_claims set status = 'invalid', result_note = public.every_team_problem(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null)), run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if public.same_school_teammate($e$, '                if public.same_school_teammate(');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '            v_pick := null;
            v_open := public.every_team_open(p_league, v_member);', '            v_pick := null;');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '    perform public.every_team_settle(p_league);
    v_tx := public.begin_roster_tx(', '    v_tx := public.begin_roster_tx(');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_open := public.every_team_open(p_league, v_team);
    v_on := coalesce(', '    v_on := coalesce(');
select pg_temp.edit('public.run_autodraft_internal(bigint)', 'r.gymnast_id = g.id) and coalesce(g.id = any (v_open), true)', 'r.gymnast_id = g.id)');
select pg_temp.edit('public.run_autodraft_internal(bigint)', 'r.gymnast_id = d.gymnast_id) and coalesce(d.gymnast_id = any (v_open), true)', 'r.gymnast_id = d.gymnast_id)');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '    v_pick bigint;
    v_open bigint[];', '    v_pick bigint;');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'r.gymnast_id = g.id) and coalesce(g.id = any (v_open), true)', 'r.gymnast_id = g.id)');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'r.gymnast_id = e.gymnast_id) and coalesce(e.gymnast_id = any (v_open), true)', 'r.gymnast_id = e.gymnast_id)');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_pick bigint;
    v_open bigint[];', '    v_pick bigint;');
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    perform public.every_team_check_pick(p_league, v_team, p_gymnast);
    perform public.live_draft_apply(', '    perform public.live_draft_apply(');
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', '    delete from public.every_team_lists where league_id = p_league;
    delete from public.live_draft_picks where league_id = p_league;', '    delete from public.live_draft_picks where league_id = p_league;');
select pg_temp.edit('public.live_draft_begin(bigint)', '    perform public.every_team_settle(p_league);
    perform public.live_draft_set_clock(', '    perform public.live_draft_set_clock(');
select pg_temp.edit('public.live_draft_begin(bigint)', $e$    -- A slow draft starts by itself, so it goes on and the rule lets go where it has to.
    if exists (select 1 from public.leagues where id = p_league and not coalesce(slow_draft, false) and public.every_team_fits(every_team, pool_limit) < cardinality(v_teams)) then
        raise exception 'There aren''t enough gymnasts to give every team one of each. Change the list in League settings first.' using errcode = 'check_violation';
    end if;
    -- Nobody to take turns with$e$, '    -- Nobody to take turns with');
select pg_temp.edit('public.league_team_limit(public.leagues)', 'least(case when l.autodraft_completed_at is null then public.every_team_fits(l.every_team, l.pool_limit) end, case when l.pool_limit is null then coalesce(l.max_teams, 50)
                    else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end) as n', 'case when l.pool_limit is null then coalesce(l.max_teams, 50)
                    else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end as n');
drop trigger ad_every_team on public.roster_gymnasts;
drop trigger leagues_every_team on public.leagues;
drop function public.guard_every_team_roster(), public.guard_every_team(), public.every_team_league(bigint), public.every_team_check_pick(bigint, bigint, bigint), public.every_team_open(bigint, bigint),
    public.every_team_turn(bigint, bigint), public.every_team_problem(bigint, bigint[], bigint[]), public.every_team_fits(text[], text), public.every_team_names(text[], int, boolean), public.every_team_name(text),
    public.every_team_filled(int[], int), public.every_team_need(int[], int), public.every_team_ranks(int[]), public.every_team_settle(bigint), public.every_team_masks(bigint), public.every_team_now(text[]);
drop table public.every_team_lists;
alter table public.leagues drop column every_team;
notify pgrst, 'reload schema';
commit;
