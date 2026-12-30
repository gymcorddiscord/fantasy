-- Takes back 20270425_trade_wheel.sql. Put the site back first, and run it before 20270423_hold_to_spin_UNDO.sql, 20270421_alias_mode_UNDO.sql and 20270405_wheel_drafts_UNDO.sql.
-- Wheelie leagues get ordinary trades again. Trades that are waiting stay.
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
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', $a$'waiver_claims', 'trade_spins', 'trade_spin_holds', 'trade_requests',$a$, $b$'waiver_claims', 'trade_requests',$b$);
select pg_temp.edit('league_backups.tables()', $a$(10, 'trade_spins', 'league_id = $1'),
           (28, 'trade_spin_holds', 'league_id = $1'),
           (11, 'trade_requests', 'league_id = $1')$a$, $b$(11, 'trade_requests', 'league_id = $1')$b$);
select pg_temp.edit('public.log_league_rules()', $a$'trade_mode', 'trade_wheel', 'waiver_process_day'$a$, $b$'trade_mode', 'waiver_process_day'$b$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$        trade_wheel = case when p_patch ? 'trade_wheel' then nullif(p_patch->>'trade_wheel', '') else trade_wheel end,
$a$, '');
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', $a$    perform 1 from public.leagues l where l.id = (select league_id from public.trade_requests where id = p_id) and public.is_commissioner(l.id) for update;
$a$, '');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                if c.add_alias_id is null and exists (select 1 from public.leagues where id = p_league and alias_mode is not null)
                   and not exists (select 1 from public.league_aliases a where a.league_id = p_league and a.gymnast_id = c.add_gymnast_id and a.known_at is not null) then
                    update public.waiver_claims set status = 'invalid', result_note = 'This league uses aliases for new gymnasts', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
$a$, '');
drop trigger aa_wait_for_league on public.trade_requests;
drop trigger aa_wait_for_league on public.waiver_claims;
drop trigger leagues_start_trade_wheel on public.leagues;
drop trigger leagues_trade_wheel_aliases on public.leagues;
drop trigger leagues_start_trade_aliases on public.leagues;
drop trigger roster_gymnasts_late_spin on public.roster_gymnasts;
drop trigger trade_requests_used_spin on public.trade_requests;
drop trigger trade_requests_spin on public.trade_requests;
drop trigger waiver_runs_end_spins on public.waiver_runs;
drop trigger waiver_claims_won_spin on public.waiver_claims;
drop trigger waiver_claims_validate_spin on public.waiver_claims;
drop function public.start_trade_wheel(), public.guard_trade_wheel_aliases(), public.start_trade_aliases(), public.guard_late_add_spin(), public.request_used_spin(), public.guard_request_spin(), public.end_trade_spins(), public.claim_won_spin(),
    public.use_trade_spin(bigint, bigint, bigint, bigint), public.wait_for_league(), public.guard_claim_spin(), public.trade_spin_problem(bigint, bigint, bigint), public.spin_for_trade(bigint, int), public.trade_spin_hold(bigint), public.trade_spin_turn(bigint, boolean, int), public.trade_wheel_choices(bigint, bigint, text), public.my_trade_spin(bigint),
    public.trade_spin_json(public.trade_spins), public.trade_spin_now(bigint, text), public.trade_wheel_of(bigint);
alter table public.trade_requests drop column trade_spin_id;
drop table public.trade_spins, public.trade_spin_holds;
alter table public.leagues drop column trade_wheel;
notify pgrst, 'reload schema';
commit;
