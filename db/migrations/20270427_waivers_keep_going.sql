-- One trade that doesn't fit anymore used to stop its league's whole waiver run, again and again: for example when a gymnast
-- changed schools and left the draft pool while someone had a trade waiting for her. Now only that trade ends.
-- And a league that's busy for more than 20 seconds is skipped until the next try, 5 minutes later, instead of holding up the others.
-- Goes after 20270421_alias_mode.sql, before or after 20270425_trade_wheel.sql. Undo: 20270427_waivers_keep_going_UNDO.sql.
begin;
set local lock_timeout = '3s';
-- All at once: with only one of them the function wouldn't work.
create or replace function pg_temp.edit(p_fn regprocedure, p_edits text[]) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn); i int;
begin
    for i in 1 .. array_length(p_edits, 1) loop
        if (length(v) - length(replace(v, p_edits[i][1], ''))) <> length(p_edits[i][1]) then
            raise exception '% has changed. Check it, then update this file.', p_fn;
        end if;
        v := replace(v, p_edits[i][1], p_edits[i][2]);
    end loop;
    execute v;
end $$;
do $$ begin
    if pg_get_functiondef('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)'::regprocedure) like '%unique_violation%' then raise exception 'This is in already. Nothing was changed.'; end if;
end $$;
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', array[
[$a$                perform public.theme_plan_set(v_member,$a$, $b$                if not public.in_league_pool(p_league, c.add_gymnast_id) then
                    update public.waiver_claims set status = 'invalid', result_note = 'She isn''t in this league''s draft pool anymore', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                begin
                perform public.theme_plan_set(v_member,$b$],
[$a$                update public.waiver_claims set status = 'won', add_gymnast_id = c.add_gymnast_id, result_note = 'Round ' || v_round, run_id = v_run where id = c.id;
$a$, $b$                update public.waiver_claims set status = 'won', add_gymnast_id = c.add_gymnast_id, result_note = 'Round ' || v_round, run_id = v_run where id = c.id;
                -- A roster rule this run didn't know about ends this trade, not everyone's waivers. Anything else, like a lock, still stops the league, and it's tried again.
                exception when check_violation or unique_violation then
                    -- Rosters can't change during a live draft. Then the trades wait.
                    if v_league.draft_style = 'live' and v_league.autodraft_completed_at is null then raise; end if;
                    update public.waiver_claims set status = 'invalid', result_note = 'This trade didn''t fit the league''s rules anymore', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end;
$b$]]);
alter function public.process_due_waivers() set lock_timeout = '20s';
commit;
