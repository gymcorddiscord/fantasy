-- Player trade requests (PRD 8.7, trimmed to Christa's rule: no team-to-team
-- trades; every trade is with the pool of free agents). A player asks to swap
-- gymnasts on their roster for free agents and says why; the commissioner
-- approves (one atomic, logged trade) or declines. Additive, backward compatible.
-- Open in no-trade leagues, and in waiver leagues that allow injury trades.

create table if not exists public.trade_requests (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    drop_ids bigint[] not null default '{}',
    add_ids bigint[] not null default '{}',
    reason text not null,
    status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled', 'failed')),
    result_note text,
    transaction_id bigint references public.league_transactions (id) on delete set null,
    decided_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists trade_requests_league on public.trade_requests (league_id, status);
create index if not exists trade_requests_member on public.trade_requests (league_member_id, status);
alter table public.trade_requests enable row level security;
drop policy if exists "Requester and commissioner can read" on public.trade_requests;
create policy "Requester and commissioner can read" on public.trade_requests for select using (
    exists (select 1 from public.league_members m where m.id = trade_requests.league_member_id and m.user_id = auth.uid())
    or public.is_commissioner(trade_requests.league_id));
-- No direct writes: everything goes through the functions below.

create or replace function public.trade_requests_open(p_league bigint)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select l.trade_mode <> 'waiver' or coalesce(l.manual_injury_trades, false) from public.leagues l where l.id = p_league
$$;
grant execute on function public.trade_requests_open(bigint) to authenticated;

-- null when the request can happen now, else a reason a person can read.
create or replace function public.trade_request_problem(p_league bigint, p_member bigint, p_drop bigint[], p_add bigint[])
returns text language plpgsql stable security definer set search_path = public as $$
declare v_size int; v_n int; v_name text; g bigint;
begin
    select roster_size into v_size from public.leagues where id = p_league;
    foreach g in array p_drop loop
        if not exists (select 1 from public.roster_gymnasts where league_member_id = p_member and gymnast_id = g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' is no longer on the roster';
        end if;
    end loop;
    foreach g in array p_add loop
        if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' is no longer a free agent';
        end if;
        if not exists (select 1 from public.gymnasts where id = g and active) then
            return 'A requested gymnast is not in the player pool';
        end if;
    end loop;
    select count(*) into v_n from public.roster_gymnasts where league_member_id = p_member;
    if v_n - cardinality(p_drop) + cardinality(p_add) > v_size then
        return 'The roster would have more than ' || v_size || ' gymnasts';
    end if;
    return null;
end $$;
revoke execute on function public.trade_request_problem(bigint, bigint, bigint[], bigint[]) from public, anon, authenticated;

create or replace function public.request_trade(p_league bigint, p_drop bigint[], p_add bigint[], p_reason text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_me bigint; v_problem text; v_id bigint;
begin
    select id into v_me from public.league_members where league_id = p_league and user_id = auth.uid();
    if v_me is null then
        raise exception 'You are not in this league' using errcode = '42501';
    end if;
    if not public.trade_requests_open(p_league) then
        raise exception 'This league uses waiver claims for every roster change' using errcode = 'check_violation';
    end if;
    p_drop := coalesce(p_drop, '{}'); p_add := coalesce(p_add, '{}');
    if cardinality(p_add) = 0 then
        raise exception 'Pick at least one free agent to add' using errcode = 'check_violation';
    end if;
    if (select count(distinct x) from unnest(p_drop || p_add) x) <> cardinality(p_drop) + cardinality(p_add) then
        raise exception 'A gymnast appears twice in this request' using errcode = 'check_violation';
    end if;
    if coalesce(length(trim(p_reason)), 0) < 3 then
        raise exception 'Tell your commissioner why you are asking' using errcode = 'check_violation';
    end if;
    if (select count(*) from public.trade_requests where league_member_id = v_me and status = 'pending') >= 5 then
        raise exception 'You can have up to 5 open requests' using errcode = 'check_violation';
    end if;
    v_problem := public.trade_request_problem(p_league, v_me, p_drop, p_add);
    if v_problem is not null then
        raise exception '%', v_problem using errcode = 'check_violation';
    end if;
    insert into public.trade_requests (league_id, league_member_id, drop_ids, add_ids, reason)
    values (p_league, v_me, p_drop, p_add, trim(p_reason)) returning id into v_id;
    return v_id;
end $$;
grant execute on function public.request_trade(bigint, bigint[], bigint[], text) to authenticated;

-- Commissioner decision. A second tap or a stale screen just returns the
-- current status. A request that can no longer happen is closed as failed.
create or replace function public.review_trade_request(p_id bigint, p_approve boolean, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r public.trade_requests; v_problem text; v_tx bigint; g bigint; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
    select * into r from public.trade_requests where id = p_id for update;
    if r.id is null or not public.is_commissioner(r.league_id) then
        raise exception 'Only the commissioner can review trade requests' using errcode = '42501';
    end if;
    if r.status <> 'pending' then
        return r.status;
    end if;
    if not p_approve then
        update public.trade_requests set status = 'declined', result_note = v_note, decided_by = auth.uid(), updated_at = now() where id = p_id;
        return 'declined';
    end if;
    perform 1 from public.leagues where id = r.league_id for update;
    v_problem := public.trade_request_problem(r.league_id, r.league_member_id, r.drop_ids, r.add_ids);
    if v_problem is not null then
        update public.trade_requests set status = 'failed', result_note = v_problem, decided_by = auth.uid(), updated_at = now() where id = p_id;
        return 'failed';
    end if;
    v_tx := public.begin_roster_tx(r.league_id, 'trade', coalesce(v_note, r.reason));
    foreach g in array r.drop_ids loop
        delete from public.roster_gymnasts where league_member_id = r.league_member_id and gymnast_id = g;
    end loop;
    foreach g in array r.add_ids loop
        insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (r.league_id, r.league_member_id, g);
    end loop;
    perform public.end_roster_tx();
    update public.trade_requests set status = 'approved', result_note = v_note, transaction_id = v_tx, decided_by = auth.uid(), updated_at = now() where id = p_id;
    -- Other open requests asking for a gymnast who was just added can't happen now.
    update public.trade_requests set status = 'failed', result_note = 'A requested free agent joined another team', updated_at = now()
     where league_id = r.league_id and status = 'pending' and add_ids && r.add_ids;
    return 'approved';
end $$;
grant execute on function public.review_trade_request(bigint, boolean, text) to authenticated;

create or replace function public.cancel_trade_request(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare r public.trade_requests;
begin
    select * into r from public.trade_requests where id = p_id for update;
    if r.id is null or not exists (select 1 from public.league_members where id = r.league_member_id and user_id = auth.uid()) then
        raise exception 'Only the team that sent this request can withdraw it' using errcode = '42501';
    end if;
    if r.status <> 'pending' then
        return r.status;
    end if;
    update public.trade_requests set status = 'cancelled', updated_at = now() where id = p_id;
    return 'cancelled';
end $$;
grant execute on function public.cancel_trade_request(bigint) to authenticated;

-- Commissioner badge: how many requests wait on them.
create or replace function public.pending_trade_requests(p_league bigint)
returns int language sql stable security definer set search_path = public, pg_temp as $$
    select case when public.is_commissioner(p_league)
                then (select count(*)::int from public.trade_requests where league_id = p_league and status = 'pending') else 0 end
$$;
grant execute on function public.pending_trade_requests(bigint) to authenticated;
