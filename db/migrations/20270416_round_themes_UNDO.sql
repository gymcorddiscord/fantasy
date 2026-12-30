-- Takes out 20270416_round_themes.sql. Put the older site back first. A theme draft that's running goes on as an ordinary one,
-- and what a league's themes were is gone for good. Rosters stay as they are.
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

select pg_temp.edit('public.log_league_rules()', '''every_team'', ''round_themes'', ''themes_spun'', ''format''', '''every_team'', ''format''');
select pg_temp.edit('public.log_league_rules()', 'when k in (''other_trade_rules'', ''round_themes'') then', 'when k = ''other_trade_rules'' then');
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', '        round_themes = case when p_patch ? ''round_themes'' then nullif(p_patch -> ''round_themes'', ''null'') else round_themes end,
        themes_spun = coalesce((p_patch->>''themes_spun'')::boolean, themes_spun),
        hard_mode = coalesce((', '        hard_mode = coalesce((');
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', '    if v_league.round_themes is not null then
        perform public.theme_plan_set(x.team, x.adds, coalesce((select array_agg((y ->> ''gymnast_id'')::bigint) from jsonb_array_elements(p_moves) y where nullif(y ->> ''from_member_id'', '''')::bigint = x.team), ''{}''))
           from (select nullif(y ->> ''to_member_id'', '''')::bigint as team, array_agg((y ->> ''gymnast_id'')::bigint) as adds from jsonb_array_elements(p_moves) y group by 1) x
          where x.team in (select id from public.league_members where league_id = p_league);
    end if;
    v_tx := public.begin_roster_tx(', '    v_tx := public.begin_roster_tx(');
select pg_temp.edit('public.do_partner_swap(bigint, bigint, bigint, bigint, bigint)', '    perform public.theme_plan_set(p_from, array[p_get], array[p_give]);
    perform public.theme_plan_set(p_to, array[p_give], array[p_get]);
    delete from public.roster_gymnasts where league_member_id = p_from', '    delete from public.roster_gymnasts where league_member_id = p_from');
select pg_temp.edit('public.partner_swap_problem(bigint, bigint, bigint, bigint)', '    return coalesce(public.theme_problem(p_from, array[p_get], array[p_give]), public.theme_problem(p_to, array[p_give], array[p_get]), ', '    return coalesce(');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', '                perform public.theme_plan_set(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null));
                insert into public.league_transactions', '                insert into public.league_transactions');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', '                declare v_theme text := public.theme_problem(v_member, array[c.add_gymnast_id], array_remove(array[c.drop_gymnast_id], null));
                begin
                    if v_theme is not null then
                        update public.waiver_claims set status = ''invalid'', result_note = v_theme, run_id = v_run where id = c.id;
                        v_failed := v_failed + 1;
                        continue;
                    end if;
                end;
                if public.same_school_teammate(', '                if public.same_school_teammate(');
select pg_temp.edit('public.validate_waiver_claim()', '        if v_league.round_themes is not null and (tg_op = ''INSERT'' or (new.add_gymnast_id, new.drop_gymnast_id) is distinct from (old.add_gymnast_id, old.drop_gymnast_id)) then
            declare v_theme text := public.theme_problem(new.league_member_id, array[new.add_gymnast_id], array_remove(array[new.drop_gymnast_id], null));
            begin
                if v_theme is not null then raise exception ''%.'', v_theme using errcode = ''check_violation''; end if;
            end;
        end if;
        select count(*) into v_pending', '        select count(*) into v_pending');
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', '    perform public.theme_plan_set(r.league_member_id, r.add_ids, r.drop_ids);
    foreach g in array r.drop_ids loop', '    foreach g in array r.drop_ids loop');
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', '        return ''The roster would have more than '' || v_size || '' gymnasts'';
    end if;
    declare v_theme text := public.theme_problem(p_member, p_add, p_drop);
    begin
        if v_theme is not null then return v_theme; end if;
    end;', '        return ''The roster would have more than '' || v_size || '' gymnasts'';
    end if;');
select pg_temp.edit('public.slow_draft_next_message(bigint)', '''wheel'', public.live_draft_wheel(d, p.n), ''spun'', (select', '''spun'', (select');
select pg_temp.edit('public.slow_draft_next_message(bigint)', '''wheel'', case when d.phase = ''live'' then public.live_draft_wheel(d, d.n) else d.wheel end,
        ''theme'', case when d.phase = ''live'' then public.round_slot(p_league, public.round_now(p_league)) ->> ''n'' end, ''spin_theme'', public.round_unspun(p_league),', '''wheel'', d.wheel,');
select pg_temp.edit('public.draft_watch(text, integer, integer)', '''hard_mode'', l.hard_mode, ''round_themes'', l.round_themes, ''themes_spun'', l.themes_spun, ''draft_wheel'', l.draft_wheel,', '''hard_mode'', l.hard_mode,');
select pg_temp.edit('public.draft_watch(text, integer, integer)', 'then l.draft_wheel else public.live_draft_wheel(d, least(d.n, cardinality(d.team_ids) * d.rounds - 1)) end,
        ''theme_order'', case when l.themes_spun then to_jsonb(coalesce(d.theme_order, ''{}'')) end,
        ''theme_ago'', case when l.themes_spun then greatest(0, floor(extract(epoch from clock_timestamp() - d.theme_at) * 1000)) end,', 'then l.draft_wheel else d.wheel end,');
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', 'then l.draft_wheel else public.live_draft_wheel(d, least(d.n, cardinality(d.team_ids) * d.rounds - 1)) end,
        ''theme_order'', case when l.themes_spun then to_jsonb(coalesce(d.theme_order, ''{}'')) end,
        ''theme_ago'', case when l.themes_spun then greatest(0, floor(extract(epoch from clock_timestamp() - d.theme_at) * 1000)) end,', 'then l.draft_wheel else d.wheel end,');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '            if v_league.round_themes is not null then
                perform set_config(''gymcord.rounds'', jsonb_build_object(v_member || '':'' || v_pick, least(v_round, v_league.roster_size))::text, true);
            end if;
            insert into public.roster_gymnasts', '            insert into public.roster_gymnasts');
select pg_temp.edit('public.run_autodraft_internal(bigint)', 'order by (g.injury_status = ''healthy'') desc, case when v_open is not null then g.injury_status = ''long_term'' end,', 'order by (g.injury_status = ''healthy'') desc,');
select pg_temp.edit('public.run_autodraft_internal(bigint)', '            v_open := coalesce(public.every_team_open(p_league, v_member), public.round_open(p_league, v_member, v_round));', '            v_open := public.every_team_open(p_league, v_member);');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    if v_spin.gymnast_id is not null or v_theme then', '    if v_spin.gymnast_id is not null then');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'order by (g.injury_status = ''healthy'') desc, case when v_open is not null then g.injury_status = ''long_term'' end,', 'order by (g.injury_status = ''healthy'') desc,');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_theme := public.live_draft_draw_theme(p_league);
    v_open := coalesce(v_open, public.round_open(p_league, v_team, public.round_now(p_league)));
    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel is not null and exists', '    if d.wheel is not null and exists');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_on boolean;
    v_theme boolean;', '    v_on boolean;');
select pg_temp.edit('public.live_draft_undo(bigint, integer)', 'if d.n > 0 and public.live_draft_wheel(d, d.n - 1) = ''gymnast'' then', 'if d.wheel = ''gymnast'' then');
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    perform public.round_check_pick(p_league, v_team, p_gymnast);
    perform public.every_team_check_pick(', '    perform public.every_team_check_pick(');
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel = ''gymnast'' then', '    if d.wheel = ''gymnast'' then');
select pg_temp.edit('public.live_draft_spin(bigint, integer, integer, integer)', '    if public.round_unspun(p_league) then raise exception ''Spin for this round''''s theme first'' using errcode = ''check_violation''; end if;
    d.wheel := public.live_draft_wheel(d, d.n);
    if d.wheel is null then', '    if d.wheel is null then');
select pg_temp.edit('public.live_draft_draw(bigint, boolean)', '    d.wheel := public.live_draft_wheel(d, d.n);
    v_team := public.live_draft_team(d, d.n);', '    v_team := public.live_draft_team(d, d.n);');
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', '      from public.gymnasts g, l
     where g.active and ((select t.ids from t) is null or g.id = any (array(select unnest(t.ids) from t)))', '      from public.gymnasts g, l
     where g.active');
select pg_temp.edit('public.wheel_gymnasts(bigint, bigint)', '    , t as materialized (select public.round_open(p_league, p_team, public.round_now(p_league)) as ids)
    select g.id, g.ncaa_team_id, g.injury_status', '    select g.id, g.ncaa_team_id, g.injury_status');
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'wheel = null, theme_order = ''{}'', theme_at = null,', 'wheel = null,');
select pg_temp.edit('public.live_draft_begin(bigint)', 'wheel = l.draft_wheel, theme_order = ''{}'', theme_at = null,', 'wheel = l.draft_wheel,');
select pg_temp.edit('public.run_injury_draft(bigint)', '                        perform public.theme_plan_set(v_member, array[c.add_gymnast_id], array[c.drop_gymnast_id]);
                        delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;', '                        delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;');
select pg_temp.edit('public.restore_removed_team(bigint)', '    perform set_config(''gymcord.team_back'', ''on'', true);
    perform set_config(''gymcord.rounds'', (select coalesce(jsonb_object_agg(t.league_member_id || '':'' || u.g, u.r), ''{}'')::text from unnest(t.gymnast_ids, t.rounds) u(g, r)
        where u.r is not null and not exists (select 1 from public.roster_gymnasts x where x.league_member_id = t.league_member_id and x.round = u.r)), true);', '    perform set_config(''gymcord.team_back'', ''on'', true);');
select pg_temp.edit('public.remove_inactive_team(bigint)', 'v.team_name, v_ids, v_rounds);', 'v.team_name, v_ids);');
select pg_temp.edit('public.remove_inactive_team(bigint)', 'team_name, gymnast_ids, rounds)', 'team_name, gymnast_ids)');
select pg_temp.edit('public.remove_inactive_team(bigint)', 'select array_agg(gymnast_id order by sort_order nulls last, id), array_agg(round order by sort_order nulls last, id) into v_ids, v_rounds from', 'select array_agg(gymnast_id order by sort_order nulls last, id) into v_ids from');
select pg_temp.edit('public.remove_inactive_team(bigint)', '    v_ids bigint[];
    v_rounds smallint[];', '    v_ids bigint[];');
select pg_temp.edit('public.host_remove_team(bigint)', 'm.team_name, v_ids, v_rounds, auth.uid());', 'm.team_name, v_ids, auth.uid());');
select pg_temp.edit('public.host_remove_team(bigint)', 'gymnast_ids, rounds, removed_by)', 'gymnast_ids, removed_by)');
select pg_temp.edit('public.host_remove_team(bigint)', 'select coalesce(array_agg(gymnast_id order by sort_order nulls last, id), ''{}''), array_agg(round order by sort_order nulls last, id) into v_ids, v_rounds from', 'select coalesce(array_agg(gymnast_id order by sort_order nulls last, id), ''{}'') into v_ids from');
select pg_temp.edit('public.host_remove_team(bigint)', '    v_out boolean;
    v_rounds smallint[];', '    v_out boolean;');
alter table public.removed_teams drop column rounds;
drop trigger ae_round_theme on public.roster_gymnasts;
drop trigger leagues_round_themes on public.leagues;
drop function public.round_check_pick(bigint, bigint, bigint), public.round_themes_league(bigint), public.live_draft_spin_theme(bigint, int, int, int), public.live_draft_draw_theme(bigint), public.guard_round_roster(), public.guard_round_themes(),
    public.theme_plan_set(bigint, bigint[], bigint[]), public.theme_problem(bigint, bigint[], bigint[]), public.theme_plan(bigint, bigint[], bigint[]), public.round_open(bigint, bigint, int, bigint[]), public.theme_left(bigint, bigint, bigint[], bigint[], boolean, bigint[], bigint[]), public.theme_pool(text), public.theme_not(bigint), public.theme_fits(bigint, text),
    public.live_draft_wheel(public.live_drafts, int), public.round_unspun(bigint), public.round_now(bigint), public.round_slot(bigint, int);
alter table public.roster_gymnasts drop column round;
alter table public.live_drafts drop column theme_order, drop column theme_at;
alter table public.leagues drop column round_themes, drop column themes_spun;
notify pgrst, 'reload schema';
commit;
