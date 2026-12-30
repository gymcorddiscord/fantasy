-- Takes back 20270403_injury_draft.sql, with every injury draft and the trade lists made for them. Rosters stay as they are now.
-- Put the older site back first, and run this at a quiet time.
begin;
set local lock_timeout = '3s';
select cron.unschedule('gymcord-injury-drafts') where exists (select 1 from cron.job where jobname = 'gymcord-injury-drafts');
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', '''partner_links'', ''injury_draft_gymnasts'')', '''partner_links'')');
select pg_temp.edit('league_backups.tables()', '(19, ''partner_swaps'', ''league_id = $1''),
           (20, ''injury_drafts'', ''league_id = $1''),
           (21, ''injury_draft_gymnasts'', ''league_id = $1'')', '(19, ''partner_swaps'', ''league_id = $1'')');
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $b$        if public.swapped_out(p_member, g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' was swapped out in the injury draft, so she can''t come back to the same team this season';
        end if;
        if g in (select o.id from public.leftover_taken(p_member) o) then$b$, $a$        if g in (select o.id from public.leftover_taken(p_member) o) then$a$);
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', $a$    perform 1 from public.leagues where id = r.league_id for update;
    if public.open_injury_draft(r.league_id) is not null then
        raise exception 'The injury draft is open, so rosters can''t change until it''s done' using errcode = 'check_violation';
    end if;$a$, $b$    perform 1 from public.leagues where id = r.league_id for update;$b$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                if public.swapped_out(v_member, c.add_gymnast_id) then
                    update public.waiver_claims set status = 'invalid', result_note = 'You swapped her out in the injury draft', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                select count(*) into v_size from public.roster_gymnasts where league_member_id = v_member;
$a$, $b$                select count(*) into v_size from public.roster_gymnasts where league_member_id = v_member;
$b$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                      where league_member_id = v_member and status = 'pending' and league_id = p_league and injury_draft_id is null
$a$, $b$                      where league_member_id = v_member and status = 'pending' and league_id = p_league
$b$);
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', $b$    select * into v_league from public.leagues where id = p_league for update;
    if public.open_injury_draft(p_league) is not null then
        raise exception 'The injury draft is open, so rosters can''t change until it''s done. Cancel it first if something needs fixing.' using errcode = 'check_violation';
    end if;
$b$, $a$    select * into v_league from public.leagues where id = p_league for update;
$a$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $b$result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending' and injury_draft_id is null;$b$, $a$result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending';$a$);
select pg_temp.edit('public.validate_waiver_claim()', $b$if tg_op = 'INSERT' and new.injury_draft_id is null and public.app_now() < public.waivers_open_at(new.league_id) then$b$, $a$if tg_op = 'INSERT' and public.app_now() < public.waivers_open_at(new.league_id) then$a$);
select pg_temp.edit('public.validate_waiver_claim()', $b$if tg_op = 'INSERT' and new.injury_draft_id is null and not public.rosters_locked() then$b$, $a$if tg_op = 'INSERT' and not public.rosters_locked() then$a$);
select pg_temp.edit('public.validate_waiver_claim()', $b$    if tg_op = 'UPDATE' then
        new.injury_draft_id := old.injury_draft_id;
    else
        new.injury_draft_id := null;
        if public.open_injury_draft(new.league_id) is not null then
            perform 1 from public.leagues where id = new.league_id for key share;   -- Waits for a run that's going on, which closes it.
            new.injury_draft_id := public.open_injury_draft(new.league_id);
        end if;
    end if;
    if new.injury_draft_id is not null and new.status = 'pending' then
        if public.app_now() >= (select run_at from public.injury_drafts where id = new.injury_draft_id) then
            raise exception 'The injury draft is running now, so trade lists are closed' using errcode = 'check_violation';
        elsif not exists (select 1 from public.injury_draft_gymnasts where injury_draft_id = new.injury_draft_id and league_member_id = new.league_member_id
                             and gymnast_id = new.drop_gymnast_id and on_list) then
            raise exception 'You can only drop gymnasts on your league host''s injury list' using errcode = 'check_violation';
        end if;
    end if;
    if v_league.trade_mode <> 'waiver' and new.injury_draft_id is null then$b$, $a$    if v_league.trade_mode <> 'waiver' then$a$);
drop trigger ad_injury_draft on public.roster_gymnasts;
drop trigger ad_injury_draft on public.waiver_claims;
delete from public.waiver_claims where injury_draft_id is not null;
alter table public.waiver_claims drop column injury_draft_id;
drop function public.guard_injury_draft(), public.process_injury_drafts(), public.run_injury_draft(bigint), public.cancel_injury_draft(bigint),
    public.save_injury_draft(bigint, timestamptz, bigint[], bigint[]), public.injury_draft(bigint), public.open_injury_draft(bigint), public.swapped_out(bigint, bigint),
    public.injury_draft_latest(int), public.injury_draft_opens(int);
drop table public.injury_draft_gymnasts, public.injury_drafts, public.injury_draft_settings;
notify pgrst, 'reload schema';
commit;
