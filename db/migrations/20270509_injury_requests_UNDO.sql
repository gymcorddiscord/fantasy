-- Undoes 20270509_injury_requests.sql: every trade request waits for the Week 1 lock again, and teams that drafted here can change their own rosters until then. Requests that were sent stay.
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
select pg_temp.edit('public.request_trade(bigint,bigint[],bigint[],text)',
$b$    p_drop := coalesce(p_drop, '{}'); p_add := coalesce(p_add, '{}');
    if not public.rosters_locked() then
        v_problem := public.early_request_problem(p_league, p_drop, p_add);
        if v_problem is not null then
            raise exception '%', v_problem using errcode = 'check_violation';
        end if;
    end if;$b$,
$a$    if not public.rosters_locked() then
        raise exception 'Trades open when the season starts. Until Week 1 locks, change your roster from your roster page.' using errcode = 'check_violation';
    end if;
    p_drop := coalesce(p_drop, '{}'); p_add := coalesce(p_add, '{}');$a$);
select pg_temp.edit('public.enforce_roster_rules()',
$b$        if not v_priv and auth.uid() is not null and public.drafted_here_lock(old.league_id)
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'Rosters lock after the draft. Ask your league host if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists (select 1 from public.league_members where id = old.league_member_id) then$b$,
$a$        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists (select 1 from public.league_members where id = old.league_member_id) then$a$);
select pg_temp.edit('public.log_member_left()', '(public.rosters_locked() or public.same_school_rule(old.league_id) or public.drafted_here_lock(old.league_id))', '(public.rosters_locked() or public.same_school_rule(old.league_id))');
drop function public.drafted_here_lock(bigint);
drop function public.early_request_problem(bigint, bigint[], bigint[]);
commit;
