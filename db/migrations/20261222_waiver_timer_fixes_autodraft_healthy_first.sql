-- Applied live Dec 22 2026 (migration waiver_timer_fixes_autodraft_healthy_first), approved by Christa.
-- Three waiver fixes, tested on a local copy with a simulated clock.
-- 1. A claim for a gymnast who has left the draft pool used to stop the whole league's run.
--    Now only that claim fails and everyone else's still go through.
-- 2. Changing the waiver day, or turning waivers on, mid-week could run claims within 5 minutes
--    because the new day's last run time had already passed. Now it waits for the next one.
-- 3. Two claims for the same gymnast: the losing one no longer says the gymnast was claimed by your own team.
alter table public.leagues add column if not exists waiver_schedule_set_at timestamptz;

create or replace function public.stamp_waiver_schedule()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
    if tg_op = 'INSERT' then
        new.waiver_schedule_set_at := now();
    elsif new.trade_mode is distinct from old.trade_mode
       or new.waiver_process_day is distinct from old.waiver_process_day then
        new.waiver_schedule_set_at := now();
    end if;
    return new;
end $$;
revoke execute on function public.stamp_waiver_schedule() from public, anon, authenticated;
drop trigger if exists leagues_stamp_waiver_schedule on public.leagues;
create trigger leagues_stamp_waiver_schedule before insert or update on public.leagues
    for each row execute function public.stamp_waiver_schedule();

CREATE OR REPLACE FUNCTION public.process_due_waivers()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l record; v_slot timestamptz; n int := 0;
begin
    for l in select * from public.leagues where trade_mode = 'waiver' loop
        v_slot := public.waiver_slot(l.waiver_process_day, now(), false);
        continue when v_slot < public.lineup_lock_at(public.current_season(), 1);
        continue when v_slot < now() - interval '3 days';
        -- A run time from before the league picked its current waiver day never counts.
        continue when v_slot < l.waiver_schedule_set_at;
        continue when exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot);
        begin
            perform pg_advisory_xact_lock(hashtext('waivers'), l.id::int);
            if not exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot) then
                perform public.run_waivers_internal(l.id, v_slot, null, null);
                n := n + 1;
            end if;
        exception when others then
            raise warning 'waivers failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $function$;

CREATE OR REPLACE FUNCTION public.run_waivers_internal(p_league bigint, p_scheduled_for timestamp with time zone, p_request uuid, p_actor uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_league public.leagues;
    v_run bigint;
    v_base bigint[];
    v_order bigint[];
    v_round int := 0;
    v_awarded_in_round int;
    v_member bigint;
    c record;
    v_size int;
    v_tx bigint;
    v_awarded int := 0;
    v_failed int := 0;
    v_log jsonb := '[]'::jsonb;
    v_team text;
    v_taken_by text;
begin
    select * into v_league from public.leagues where id = p_league for update;
    insert into public.waiver_runs (league_id, scheduled_for, request_id, triggered_by)
    values (p_league, p_scheduled_for, p_request, p_actor) returning id into v_run;
    perform set_config('gymcord.privileged', 'on', true);

    v_base := public.waiver_base_order(p_league);
    loop
        v_round := v_round + 1;
        v_awarded_in_round := 0;
        v_order := public.waiver_round_order(v_base, coalesce(v_league.waiver_priority, 'reverse_fixed'), v_round);
        foreach v_member in array v_order loop
            for c in select * from public.waiver_claims
                      where league_member_id = v_member and status = 'pending' and league_id = p_league
                      order by rank, id for update loop
                v_taken_by := null;
                if not exists (select 1 from public.gymnasts where id = c.add_gymnast_id and active) then
                    update public.waiver_claims set status = 'invalid', result_note = 'That gymnast is no longer in the draft pool', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                select m.team_name into v_taken_by from public.roster_gymnasts r join public.league_members m on m.id = r.league_member_id
                 where r.league_id = p_league and r.gymnast_id = c.add_gymnast_id;
                if v_taken_by is not null then
                    update public.waiver_claims set status = 'lost', result_note = case when exists (select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.add_gymnast_id) then 'You already got this gymnast with another claim' else 'Claimed by ' || v_taken_by end, run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if c.drop_gymnast_id is not null and not exists (
                    select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id) then
                    update public.waiver_claims set status = 'invalid', result_note = 'The gymnast you meant to drop already left your roster', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                select count(*) into v_size from public.roster_gymnasts where league_member_id = v_member;
                if c.drop_gymnast_id is null and v_size >= v_league.roster_size then
                    update public.waiver_claims set status = 'invalid', result_note = 'Roster was full and the claim had no drop', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                insert into public.league_transactions (league_id, kind, actor_id, note, waiver_run_id)
                values (p_league, 'waiver', p_actor, null, v_run) returning id into v_tx;
                perform set_config('gymcord.tx_id', v_tx::text, true);
                if c.drop_gymnast_id is not null then
                    delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;
                end if;
                insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, v_member, c.add_gymnast_id);
                perform set_config('gymcord.tx_id', '', true);
                update public.waiver_claims set status = 'won', result_note = 'Round ' || v_round, run_id = v_run where id = c.id;
                select team_name into v_team from public.league_members where id = v_member;
                v_log := v_log || jsonb_build_object('round', v_round, 'team', v_team, 'claim', c.id);
                v_awarded := v_awarded + 1;
                v_awarded_in_round := v_awarded_in_round + 1;
                if c.drop_gymnast_id is not null then
                    update public.waiver_claims set status = 'invalid', result_note = 'That drop was used by a claim that won', run_id = v_run
                     where league_member_id = v_member and status = 'pending' and drop_gymnast_id = c.drop_gymnast_id;
                end if;
                exit;
            end loop;
        end loop;
        exit when v_awarded_in_round = 0 or v_round > 200;
    end loop;

    perform set_config('gymcord.privileged', '', true);
    update public.waiver_runs set finished_at = now(), awarded = v_awarded, failed = v_failed, log = v_log where id = v_run;
    return v_run;
end $function$;
-- When a draft list runs out, automatic picks take healthy gymnasts first.
-- Injured gymnasts a player put on their own list are still drafted.
CREATE OR REPLACE FUNCTION public.run_autodraft_internal(p_league bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_league public.leagues;
    v_base bigint[];
    v_order bigint[];
    v_round int := 0;
    v_member bigint;
    v_pick bigint;
    v_picks int := 0;
    v_any boolean;
    v_tx bigint;
    n int;
begin
    select * into v_league from public.leagues where id = p_league for update;
    if v_league.autodraft_completed_at is not null then return 0; end if;
    select coalesce(array_agg(id order by coalesce(draft_position, 100000), id), '{}') into v_base
      from public.league_members where league_id = p_league;
    n := coalesce(array_length(v_base, 1), 0);
    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Autodraft');
    loop
        v_round := v_round + 1;
        v_any := false;
        if v_league.draft_order = 'snake' and v_round % 2 = 0 then
            select array_agg(v_base[i] order by i desc) into v_order from generate_subscripts(v_base, 1) i;
        elsif v_league.draft_order = 'rotating' and n > 0 then
            v_order := v_base[((v_round - 1) % n) + 1:n] || v_base[1:((v_round - 1) % n)];
        else
            v_order := v_base;
        end if;
        foreach v_member in array v_order loop
            continue when (select count(*) from public.roster_gymnasts where league_member_id = v_member) >= v_league.roster_size;
            v_pick := null;
            select d.gymnast_id into v_pick from public.draft_list_entries d join public.gymnasts g on g.id = d.gymnast_id and g.active
             where d.league_member_id = v_member
               and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = d.gymnast_id)
             order by d.rank limit 1;
            if v_pick is null then
                select g.id into v_pick from public.gymnasts g
                 where g.active and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
                 order by (g.injury_status = 'healthy') desc, g.season_average desc nulls last, g.id limit 1;
            end if;
            continue when v_pick is null;
            insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, v_member, v_pick);
            v_picks := v_picks + 1;
            v_any := true;
        end loop;
        exit when not v_any or v_round > 60;
    end loop;
    perform public.end_roster_tx();
    update public.leagues set autodraft_completed_at = now() where id = p_league;
    return v_picks;
end $function$;
