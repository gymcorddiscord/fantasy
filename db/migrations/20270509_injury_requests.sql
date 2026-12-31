-- In leagues that take trade requests, teams can ask to replace an injured gymnast as soon as the draft here is done.
-- Everything else still opens when Week 1 locks, and until then teams can't drop anyone themselves. They can fill an open spot, so someone who joins late gets a team. Leagues that drafted somewhere else can change their own rosters until then.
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

-- Why a request can't be sent before Week 1 locks, or null if it can.
create function public.early_request_problem(p_league bigint, p_drop bigint[], p_add bigint[])
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare l public.leagues; v_name text;
begin
    select * into l from public.leagues where id = p_league;
    -- A gymnast wheel league spins for whoever joins, and that starts when Week 1 locks.
    if public.trade_wheel_of(p_league) is not null
       or (l.draft_style = 'previously_drafted' and not coalesce(l.placeholders, false))
       or (l.draft_style <> 'previously_drafted' and l.autodraft_completed_at is null) then
        return 'Trades open when Week 1 locks';
    end if;
    if public.open_injury_draft(p_league) is not null then
        return 'The injury draft is open, so rosters can''t change until it''s done';
    end if;
    select g.first_name || ' ' || g.last_name into v_name from public.gymnasts g
     where g.id = any (p_drop) and g.active and not (g.injury_status = 'long_term'
        or g.injury_status = 'short_term' and not (l.trade_mode = 'waiver' and not coalesce(l.any_reason_swaps, false) and coalesce(l.season_ending_only, false))) limit 1;
    if v_name is not null then return 'Until Week 1 locks, only injured gymnasts can be replaced, and ' || v_name || ' isn''t marked injured'; end if;
    if cardinality(p_add) <> cardinality(p_drop) then return 'Until Week 1 locks, each new gymnast has to replace an injured one'; end if;
    return null;
end $$;
revoke all on function public.early_request_problem(bigint, bigint[], bigint[]) from public, anon, authenticated;

select pg_temp.edit('public.request_trade(bigint,bigint[],bigint[],text)',
$a$    if not public.rosters_locked() then
        raise exception 'Trades open when the season starts. Until Week 1 locks, change your roster from your roster page.' using errcode = 'check_violation';
    end if;
    p_drop := coalesce(p_drop, '{}'); p_add := coalesce(p_add, '{}');$a$,
$b$    p_drop := coalesce(p_drop, '{}'); p_add := coalesce(p_add, '{}');
    if not public.rosters_locked() then
        v_problem := public.early_request_problem(p_league, p_drop, p_add);
        if v_problem is not null then
            raise exception '%', v_problem using errcode = 'check_violation';
        end if;
    end if;$b$);

-- After a draft here, until Week 1 locks. From then on rosters_locked() does it.
create function public.drafted_here_lock(p_league bigint)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select coalesce((select l.draft_style <> 'previously_drafted' and l.autodraft_completed_at is not null and not public.rosters_locked()
                       from public.leagues l where l.id = p_league), false)
$$;
revoke all on function public.drafted_here_lock(bigint) from public, anon, authenticated;
select pg_temp.edit('public.enforce_roster_rules()',
$a$        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists (select 1 from public.league_members where id = old.league_member_id) then$a$,
$b$        if not v_priv and auth.uid() is not null and public.drafted_here_lock(old.league_id)
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'Rosters lock after the draft. Ask your league host if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists (select 1 from public.league_members where id = old.league_member_id) then$b$);
-- Leaving and joining again would give an empty team to fill with anyone.
select pg_temp.edit('public.log_member_left()', '(public.rosters_locked() or public.same_school_rule(old.league_id))', '(public.rosters_locked() or public.same_school_rule(old.league_id) or public.drafted_here_lock(old.league_id))');
commit;
