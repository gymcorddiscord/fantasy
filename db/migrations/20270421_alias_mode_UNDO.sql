-- Undoes 20270421_alias_mode.sql. Put the older site back first, at a quiet time. Rosters from drafts that ended stay as they are.
-- It stops if a league with aliases is drafting right now: let that finish, or have its host cancel it.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts d join public.leagues l on l.id = d.league_id where l.alias_mode is not null and d.phase = 'live') then
        raise exception 'A league with aliases is drafting right now';
    end if;
end $$;
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('league_backups.restore(bigint, timestamptz)', $b$        if r.t = 'league_aliases' then
            c.data := jsonb_set(c.data, '{league_aliases}', (select coalesce(jsonb_agg(case when exists (select 1 from public.league_members m where m.id = (a ->> 'picked_by')::bigint) then a else a || '{"picked_by": null}' end), '[]')
                                                              from jsonb_array_elements(coalesce(c.data -> 'league_aliases', '[]')) a));
        end if;
        execute format($q$insert into public.%1$I overriding$b$, $a$        execute format($q$insert into public.%1$I overriding$a$);
select pg_temp.edit('league_backups.restore(bigint, timestamptz)', $b$ 'draft_list_entries', 'alias_list_entries',$b$, $a$ 'draft_list_entries',$a$);
select pg_temp.edit('league_backups.tables()', $b$(3, 'league_aliases', 'league_id = $1'),
           (3, 'league_alias_gymnasts', 'league_id = $1'),
           (4, 'alias_list_entries', 'league_id = $1'),
           (4, 'draft_list_entries',$b$, $a$(4, 'draft_list_entries',$a$);
select pg_temp.edit('public.injury_draft(bigint)', $b$        'on', (v_season >= (select first_season from public.injury_draft_settings) or public.is_qa_league(p_league))
              and exists (select 1 from public.leagues where id = p_league and alias_mode is null),$b$, $a$        'on', v_season >= (select first_season from public.injury_draft_settings) or public.is_qa_league(p_league),$a$);
select pg_temp.edit('public.save_injury_draft(bigint, timestamptz, bigint[], bigint[])', $b$        raise exception 'Your league has to draft first' using errcode = 'check_violation';
    elsif l.alias_mode is not null then
        raise exception 'Injury drafts don''t work with aliases yet' using errcode = 'check_violation';$b$, $a$        raise exception 'Your league has to draft first' using errcode = 'check_violation';$a$);
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', $b$values (p_league, v_to, public.alias_match(p_league, (m->>'gymnast_id')::bigint));$b$, $a$values (p_league, v_to, (m->>'gymnast_id')::bigint);$a$);
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', $b$    select * into v_league from public.leagues where id = p_league for update;
    if v_league.alias_mode is not null then
        -- An alias gets its gymnast here, so before the draft this would give everyone away.
        if not public.alias_trading(v_league) then raise exception 'In this league, teams get their gymnasts when the draft ends' using errcode = 'check_violation'; end if;
        -- One that everyone knows goes by her own id. Any other stays an alias until every check is done, or an error could say who it is.
        select jsonb_agg(case when nullif(x ->> 'to_member_id', '') is null then x
                              else x || jsonb_build_object('gymnast_id', case when (x ->> 'gymnast_id')::bigint > 0 then public.alias_match(p_league, (x ->> 'gymnast_id')::bigint)
                                   else coalesce((select a.gymnast_id from public.league_aliases a where a.league_id = p_league and a.id = -(x ->> 'gymnast_id')::bigint and a.known_at is not null), (x ->> 'gymnast_id')::bigint) end) end)
          into p_moves from jsonb_array_elements(p_moves) x;
    end if;$b$, $a$    select * into v_league from public.leagues where id = p_league for update;$a$);
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', $b$values (r.league_id, r.league_member_id, public.alias_match(r.league_id, g));$b$, $a$values (r.league_id, r.league_member_id, g);$a$);
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $b$    foreach g in array p_add loop
        if exists (select 1 from public.leagues where id = p_league and alias_mode is not null) then
            if not (select public.alias_trading(l) from public.leagues l where l.id = p_league) then return 'In this league, teams get their gymnasts when the draft ends'; end if;
            select a.name, case when a.known_at is not null then a.gymnast_id end, a.known_at into v_name, v_who, v_known
              from public.league_aliases a where a.league_id = p_league and (a.id = -g or a.gymnast_id = g and a.known_at is not null);
            if not found then return 'Pick an alias. Only gymnasts who have been on a team here can be added by name'; end if;
            continue when v_known is null;
            g := v_who;
        end if;$b$, $a$    foreach g in array p_add loop$a$);
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $b$v_name text; g bigint; v_who bigint; v_known timestamptz;$b$, $a$v_name text; g bigint;$a$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $b$set status = 'won', add_gymnast_id = c.add_gymnast_id, result_note$b$, $a$set status = 'won', result_note$a$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $b$                v_taken_by := null;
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
                end if;$b$, $a$                v_taken_by := null;$a$);
select pg_temp.edit('public.validate_waiver_claim()', $b$        if new.add_alias_id is null and not exists (select 1 from public.gymnasts where id = new.add_gymnast_id and active) then$b$, $a$        if not exists (select 1 from public.gymnasts where id = new.add_gymnast_id and active) then$a$);
select pg_temp.edit('public.validate_waiver_claim()', $b$        if v_league.alias_mode is not null and not public.alias_trading(v_league) then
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
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then$b$, $a$        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then$a$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$        'has_list', exists (select 1 from public.alias_list_entries e where e.league_member_id = public.live_draft_team(d, d.n)
                               and exists (select 1 from public.leagues where id = p_league and alias_mode is not null)
                               and not exists (select 1 from public.live_draft_picks p where p.league_id = p_league and p.alias_id = e.alias_id))
            or not exists (select 1 from public.leagues where id = p_league and alias_mode is not null) and exists ($b$, $a$        'has_list', exists ($a$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$e.gymnast_id = p.gymnast_id)
                                                                       or exists (select 1 from public.alias_list_entries e where e.league_member_id = p.league_member_id and e.alias_id = p.alias_id),$b$, $a$e.gymnast_id = p.gymnast_id),$a$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$where p.league_id = d.league_id and p.n >= coalesce(d.told_n, 0) and (g.id is not null or al.id is not null)$b$, $a$where p.league_id = d.league_id and p.n >= coalesce(d.told_n, 0)$a$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$                        left join public.gymnasts g on g.id = p.gymnast_id
                        left join public.league_aliases al on al.id = p.alias_id$b$, $a$                        join public.gymnasts g on g.id = p.gymnast_id$a$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$'gymnast', coalesce(al.name, g.first_name || ' ' || g.last_name),$b$, $a$'gymnast', g.first_name || ' ' || g.last_name,$a$);
select pg_temp.edit('public.log_league_rules()', $b$'hard_mode', 'alias_mode', 'every_team'$b$, $a$'hard_mode', 'every_team'$a$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $b$        alias_mode = case when p_patch ? 'alias_mode' then nullif(p_patch->>'alias_mode', '') else alias_mode end,
        hard_mode = coalesce($b$, $a$        hard_mode = coalesce($a$);
select pg_temp.edit('public.save_draft_list(bigint, bigint[])', $b$    if exists (select 1 from public.league_members m join public.leagues l on l.id = m.league_id where m.id = p_member and l.alias_mode is not null) then
        -- A page from before aliases would empty the list without a word.
        if exists (select 1 from unnest(p_gymnast_ids) x where x > 0) then raise exception 'This league drafts aliases. Refresh the page to see them.' using errcode = 'check_violation'; end if;
        delete from public.alias_list_entries where league_member_id = p_member;
        insert into public.alias_list_entries (league_id, league_member_id, alias_id, rank)
        select a.league_id, p_member, a.id, min(x.i) from unnest(p_gymnast_ids) with ordinality x(id, i) join public.league_aliases a on a.id = -x.id
         where a.league_id = (select league_id from public.league_members where id = p_member) group by a.id;
        return;
    end if;
    delete from public.draft_list_entries where league_member_id = p_member;$b$, $a$    delete from public.draft_list_entries where league_member_id = p_member;$a$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $b$'hard_mode', l.hard_mode, 'aliases', public.alias_pool(l.id) -> 'aliases',$b$, $a$'hard_mode', l.hard_mode,$a$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $b$v_from := case when (l.alias_mode is not null and v_phase = 'done') or p_have is null$b$, $a$v_from := case when p_have is null$a$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $b$jsonb_build_array(p.league_member_id, coalesce(p.gymnast_id, -p.alias_id))$b$, $a$jsonb_build_array(p.league_member_id, p.gymnast_id)$a$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $b$select case when (l.alias_mode is not null and d.phase = 'done') or p_undos is distinct from$b$, $a$select case when p_undos is distinct from$a$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $b$jsonb_build_array(p.league_member_id, coalesce(p.gymnast_id, -p.alias_id), p.auto)$b$, $a$jsonb_build_array(p.league_member_id, p.gymnast_id, p.auto)$a$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $b$    if p_gymnast > 0 and not exists (select 1 from public.gymnasts where id = p_gymnast and active) then$b$, $a$    if not exists (select 1 from public.gymnasts where id = p_gymnast and active) then$a$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $b$    if (select alias_mode from public.leagues where id = p_league) is not null then
        select name into v_name from public.league_aliases where league_id = p_league and id = -p_gymnast;
        if v_name is null then
            raise exception 'That alias isn''t in this draft' using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.live_draft_picks where league_id = p_league and alias_id = -p_gymnast) then
            raise exception '% is already taken. Pick someone else.', v_name using errcode = 'check_violation';
        end if;
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$b$, $a$    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$a$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $b$    if not v_mine and exists (select 1 from public.leagues where id = p_league and alias_mode = 'host') then
        raise exception 'The league host knows who every alias is, so only the player can make this pick' using errcode = '42501';
    end if;
    if d.paused_ms is not null and not public.is_commissioner(p_league) then$b$, $a$    if d.paused_ms is not null and not public.is_commissioner(p_league) then$a$);
select pg_temp.edit('public.live_draft_apply(bigint, bigint, boolean, boolean)', $b$    insert into public.live_draft_picks (league_id, n, league_member_id, gymnast_id, alias_id, auto, timed_out)
    values (p_league, d.n, v_team, case when p_gymnast > 0 then p_gymnast end, case when p_gymnast < 0 then -p_gymnast end, p_auto, p_timed_out);
    if d.n + 1 >= cardinality(d.team_ids) * d.rounds and (select alias_mode from public.leagues where id = p_league) is not null then
        perform public.alias_reveal(p_league, d.tx_id);
    end if;
$b$, $a$    insert into public.live_draft_picks (league_id, n, league_member_id, gymnast_id, auto, timed_out)
    values (p_league, d.n, v_team, p_gymnast, p_auto, p_timed_out);
$a$);
select pg_temp.edit('public.live_draft_apply(bigint, bigint, boolean, boolean)', $b$    if (p_gymnast < 0) is distinct from ((select alias_mode from public.leagues where id = p_league) is not null) and p_gymnast is not null then
        raise exception 'That can''t be drafted here' using errcode = 'check_violation';
    end if;
    -- An alias goes on a roster when the draft ends.
    if p_gymnast > 0 then$b$, $a$    if p_gymnast is not null then$a$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $b$    -- In a league with aliases it's one of those, below zero.
    v_pick := coalesce(-public.alias_choice(p_league, v_team), v_pick);
    if v_pick is null then$b$, $a$    if v_pick is null then$a$);
select pg_temp.edit('public.run_autodraft_internal(bigint)', $b$    if v_league.alias_mode is not null then return public.alias_autodraft(p_league, v_base); end if;
    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Autodraft');$b$, $a$    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Autodraft');$a$);
create or replace function public.draft_waits_for(p_league bigint) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when public.app_now() < public.lineup_lock_at(public.current_season(), 1) - interval '12 hours' then public.uneven_groups(p_league) end
$function$;
drop trigger ab_alias_on_roster on public.roster_gymnasts;
drop trigger leagues_alias_mode on public.leagues;
drop trigger ae_alias_host_team on public.league_members;
drop function public.alias_trading(public.leagues), public.alias_name(text), public.guard_alias_mode(), public.guard_alias_host_team(), public.alias_waits_for(bigint), public.host_aliases(bigint), public.save_aliases(bigint, jsonb),
    public.alias_pool(bigint), public.my_alias_list(bigint), public.alias_choice(bigint, bigint), public.alias_match(bigint, bigint), public.alias_on_roster(), public.alias_reveal(bigint, bigint), public.alias_autodraft(bigint, bigint[]);
-- A league that was going to draft aliases doesn't draft gymnasts nobody chose. The host sets a new time.
update public.leagues set autodraft_start_at = null where alias_mode is not null and (draft_style = 'autodraft' or slow_draft) and autodraft_completed_at is null;
-- A league backup from before this with a trade for an alias in it can't be brought back anymore.
alter table public.live_draft_picks drop column alias_id;
-- Trades that still wait for an alias can't go through anymore.
alter table public.waiver_claims disable trigger user;
delete from public.waiver_claims where add_gymnast_id is null;
alter table public.waiver_claims enable trigger user;
update public.trade_requests set status = 'cancelled' where status = 'pending' and 0 > any (add_ids);
alter table public.waiver_claims drop constraint waiver_claims_adds_someone, drop column add_alias_id, alter column add_gymnast_id set not null;
drop table public.alias_list_entries, public.league_alias_gymnasts, public.league_aliases;
alter table public.leagues drop column alias_mode;
notify pgrst, 'reload schema';
commit;
