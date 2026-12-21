-- Gymcord Fantasy: roster rules, waiver wire, commissioner trades, transaction
-- history, league settings editing, autodraft, admin tools.
-- Every rule lives in the database so it holds no matter which client (stable
-- site, test site, or a console call) makes the request.
-- Backward compatible with the stable site: no columns removed or renamed;
-- direct roster inserts/deletes keep working until Week 1 locks.

-- ===== Helpers ==============================================================
create or replace function public.is_admin(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (select 1 from public.profiles where id = p_user and role = 'admin')
$$;

create or replace function public.is_commissioner(p_league bigint, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (select 1 from public.leagues where id = p_league and commissioner_id = p_user)
        or public.is_admin(p_user)
$$;

-- True once the season's Week 1 has locked: rosters stop being a free-for-all.
create or replace function public.rosters_locked()
returns boolean language sql stable set search_path = public, pg_temp as $$
    select public.app_now() >= public.lineup_lock_at(public.current_season(), 1)
$$;

grant execute on function public.is_admin(uuid), public.is_commissioner(bigint, uuid), public.rosters_locked() to anon, authenticated;

-- ===== New league / member columns ===========================================
alter table public.league_members add column if not exists draft_position int;
alter table public.leagues add column if not exists autodraft_completed_at timestamptz;
alter table public.leagues add column if not exists settings_updated_at timestamptz;

-- ===== Scoring rules per week ================================================
-- Changing UP/COUNT mid-season applies from the next unlocked week only, so
-- past weeks keep the rules they were played under.
create table if not exists public.league_scoring_periods (
    league_id bigint not null references public.leagues (id) on delete cascade,
    season_year int not null,
    from_week int not null check (from_week >= 1),
    up_count int not null,
    count_score int not null,
    created_at timestamptz not null default now(),
    primary key (league_id, season_year, from_week)
);
alter table public.league_scoring_periods enable row level security;
drop policy if exists "Scoring periods are readable" on public.league_scoring_periods;
create policy "Scoring periods are readable" on public.league_scoring_periods for select using (true);

create or replace function public.league_rules_for_week(p_league bigint, p_season int, p_week int,
                                                        out up_count int, out count_score int)
language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(p.up_count, l.up_count), coalesce(p.count_score, l.count_score)
      from public.leagues l
      left join lateral (select sp.up_count, sp.count_score from public.league_scoring_periods sp
                          where sp.league_id = l.id and sp.season_year = p_season and sp.from_week <= p_week
                          order by sp.from_week desc limit 1) p on true
     where l.id = p_league
$$;
grant execute on function public.league_rules_for_week(bigint, int, int) to anon, authenticated;

create or replace function public.enforce_lineup_up_cap()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_up int; v_count int;
begin
    select up_count into v_up from public.league_rules_for_week(new.league_id, new.season_year, new.week_number);
    select count(*) into v_count from public.lineup_selections
     where league_member_id = new.league_member_id and season_year = new.season_year
       and week_number = new.week_number and event = new.event;
    if v_count >= v_up then
        raise exception 'Only % gymnasts can be up on % each week', v_up, new.event using errcode = 'check_violation';
    end if;
    return new;
end $$;

create or replace view public.team_week_event_results as
with picks as (
    select ls.league_id, ls.league_member_id, ls.season_year, ls.week_number, ls.event, ls.gymnast_id,
           s.score, r.count_score
      from public.lineup_selections ls
      cross join lateral public.league_rules_for_week(ls.league_id, ls.season_year, ls.week_number) r
      left join public.gymnast_event_week_scores s
             on s.gymnast_id = ls.gymnast_id and s.season_year = ls.season_year
            and s.week_number = ls.week_number and s.event = ls.event
     where ls.week_number >= 1
       and (public.app_now() >= public.lineup_lock_at(ls.season_year, ls.week_number)
            or exists (select 1 from public.league_members m where m.id = ls.league_member_id and m.user_id = auth.uid()))
)
select league_id, league_member_id, season_year, week_number, event, gymnast_id, score,
       rank_in_event, (score is not null and rank_in_event <= count_score) as counted
  from (select p.*, row_number() over (partition by league_member_id, season_year, week_number, event
                                       order by score desc nulls last, gymnast_id) as rank_in_event
          from picks p) r;

-- Lineup cleanup follows the (possibly time-travelled) app clock.
create or replace function public.cleanup_lineups_on_roster_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    delete from public.lineup_selections
     where league_member_id = old.league_member_id and gymnast_id = old.gymnast_id
       and public.app_now() < public.lineup_lock_at(season_year, week_number);
    return old;
end $$;

-- ===== Transaction history ===================================================
create table if not exists public.league_transactions (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    kind text not null check (kind in ('add', 'drop', 'waiver', 'trade', 'commissioner', 'autodraft')),
    actor_id uuid references auth.users (id) on delete set null,
    note text,
    waiver_run_id bigint,
    created_at timestamptz not null default now()
);
create table if not exists public.league_transaction_items (
    id bigint generated always as identity primary key,
    transaction_id bigint not null references public.league_transactions (id) on delete cascade,
    league_member_id bigint references public.league_members (id) on delete set null,
    team_name text not null,
    gymnast_id bigint not null references public.gymnasts (id) on delete cascade,
    action text not null check (action in ('add', 'drop'))
);
create index if not exists league_transactions_league on public.league_transactions (league_id, created_at desc);
create index if not exists league_transaction_items_tx on public.league_transaction_items (transaction_id);
alter table public.league_transactions enable row level security;
alter table public.league_transaction_items enable row level security;
drop policy if exists "Transactions are readable" on public.league_transactions;
create policy "Transactions are readable" on public.league_transactions for select using (true);
drop policy if exists "Transaction items are readable" on public.league_transaction_items;
create policy "Transaction items are readable" on public.league_transaction_items for select using (true);

-- Roster changes made inside an RPC join that RPC's transaction (gymcord.tx_id);
-- plain adds/drops after Week 1 locks get a transaction of their own.
-- Preseason roster building isn't logged (it would bury the interesting moves).
create or replace function public.log_roster_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_tx bigint := nullif(current_setting('gymcord.tx_id', true), '')::bigint;
    v_row public.roster_gymnasts := case when tg_op = 'INSERT' then new else old end;
    v_team text;
begin
    if v_tx is null then
        if not public.rosters_locked() then return null; end if;
        select team_name into v_team from public.league_members where id = v_row.league_member_id;
        if v_team is null then return null; end if; -- team itself is being deleted
        insert into public.league_transactions (league_id, kind, actor_id)
        values (v_row.league_id, case when tg_op = 'INSERT' then 'add' else 'drop' end, auth.uid())
        returning id into v_tx;
    end if;
    select team_name into v_team from public.league_members where id = v_row.league_member_id;
    if v_team is null then return null; end if; -- team itself is being deleted
    insert into public.league_transaction_items (transaction_id, league_member_id, team_name, gymnast_id, action)
    values (v_tx, v_row.league_member_id, v_team, v_row.gymnast_id, case when tg_op = 'INSERT' then 'add' else 'drop' end);
    return null;
end $$;
drop trigger if exists roster_gymnasts_log on public.roster_gymnasts;
create trigger roster_gymnasts_log after insert or delete on public.roster_gymnasts
    for each row execute function public.log_roster_change();

-- ===== Roster rules ==========================================================
-- Before Week 1 locks: build rosters freely (first come, first served).
-- After: players can't drop directly; in waiver leagues every move is a
-- claim; in no-trade leagues adds are allowed only to fill open spots when
-- the league turned on late roster adds. Commissioner tools and waiver
-- processing run with gymcord.privileged = on and skip these checks.
create or replace function public.enforce_roster_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_league public.leagues;
    v_count int;
    v_priv boolean := coalesce(current_setting('gymcord.privileged', true), '') = 'on';
begin
    if tg_op = 'INSERT' then
        -- Upserts that only reorder an existing row (roster drag-to-reorder) and
        -- duplicate inserts the unique key will reject/skip need no checks.
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id) then
            return new;
        end if;
        -- Serialize changes per team so two quick adds can't both squeeze into the last spot.
        perform 1 from public.league_members where id = new.league_member_id for update;
        select * into v_league from public.leagues where id = new.league_id;
        if not exists (select 1 from public.league_members where id = new.league_member_id and league_id = new.league_id) then
            raise exception 'That team is not in this league' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from public.gymnasts where id = new.gymnast_id and active) then
            raise exception 'That gymnast is not in the player pool' using errcode = 'check_violation';
        end if;
        select count(*) into v_count from public.roster_gymnasts where league_member_id = new.league_member_id;
        if v_count >= v_league.roster_size then
            raise exception 'Roster is full (% of % spots filled)', v_count, v_league.roster_size using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked() then
            if v_league.trade_mode = 'waiver' then
                raise exception 'Rosters are locked for the season. Put in a waiver claim to add a gymnast.' using errcode = 'check_violation';
            elsif not v_league.late_roster_adds then
                raise exception 'Rosters are locked for the season. Ask your commissioner about roster moves.' using errcode = 'check_violation';
            end if;
        end if;
        if new.sort_order is null then
            select coalesce(max(sort_order), 0) + 1 into new.sort_order from public.roster_gymnasts where league_member_id = new.league_member_id;
        end if;
        return new;
    else
        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'Rosters are locked for the season. Drop a gymnast as part of a waiver claim, or ask your commissioner.' using errcode = 'check_violation';
        end if;
        return old;
    end if;
end $$;
drop trigger if exists roster_gymnasts_enforce_size on public.roster_gymnasts;
drop trigger if exists roster_gymnasts_rules on public.roster_gymnasts;
create trigger roster_gymnasts_rules before insert or delete on public.roster_gymnasts
    for each row execute function public.enforce_roster_rules();

-- Runs a block of privileged roster changes as one logged transaction.
create or replace function public.begin_roster_tx(p_league bigint, p_kind text, p_note text, p_run bigint default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_tx bigint;
begin
    insert into public.league_transactions (league_id, kind, actor_id, note, waiver_run_id)
    values (p_league, p_kind, auth.uid(), p_note, p_run) returning id into v_tx;
    perform set_config('gymcord.tx_id', v_tx::text, true);
    perform set_config('gymcord.privileged', 'on', true);
    return v_tx;
end $$;
create or replace function public.end_roster_tx()
returns void language plpgsql security definer set search_path = public as $$
begin
    perform set_config('gymcord.tx_id', '', true);
    perform set_config('gymcord.privileged', '', true);
end $$;
revoke execute on function public.begin_roster_tx(bigint, text, text, bigint), public.end_roster_tx() from public, anon, authenticated;

-- ===== Commissioner manual trade / roster move ================================
-- p_moves: [{ "gymnast_id": 1, "from_member_id": 2 | null, "to_member_id": 3 | null }]
-- null from = free agent, null to = release to free agents. All or nothing.
create or replace function public.commissioner_roster_move(p_league bigint, p_moves jsonb, p_note text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
    v_league public.leagues;
    v_tx bigint;
    m jsonb;
    v_g bigint; v_from bigint; v_to bigint;
    v_bad text;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the commissioner can make roster moves' using errcode = '42501';
    end if;
    if coalesce(length(trim(p_note)), 0) < 3 then
        raise exception 'Add a short note explaining the move' using errcode = 'check_violation';
    end if;
    if jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) = 0 then
        raise exception 'Pick at least one gymnast to move' using errcode = 'check_violation';
    end if;
    select * into v_league from public.leagues where id = p_league for update;
    if (select count(distinct (x->>'gymnast_id')) from jsonb_array_elements(p_moves) x) <> jsonb_array_length(p_moves) then
        raise exception 'A gymnast appears twice in this move' using errcode = 'check_violation';
    end if;

    v_tx := public.begin_roster_tx(p_league, case when (select bool_and((x->>'from_member_id') is not null and (x->>'to_member_id') is not null) from jsonb_array_elements(p_moves) x) then 'trade' else 'commissioner' end, trim(p_note));

    -- Validate and remove first, then add, so swaps between full rosters work.
    for m in select * from jsonb_array_elements(p_moves) loop
        v_g := (m->>'gymnast_id')::bigint;
        v_from := nullif(m->>'from_member_id', '')::bigint;
        v_to := nullif(m->>'to_member_id', '')::bigint;
        if v_from is not distinct from v_to then
            raise exception 'Each gymnast has to move somewhere new' using errcode = 'check_violation';
        end if;
        if v_from is not null then
            if not exists (select 1 from public.roster_gymnasts where league_id = p_league and league_member_id = v_from and gymnast_id = v_g) then
                select first_name || ' ' || last_name into v_bad from public.gymnasts where id = v_g;
                raise exception '% is no longer on that team', coalesce(v_bad, 'That gymnast') using errcode = 'check_violation';
            end if;
            delete from public.roster_gymnasts where league_member_id = v_from and gymnast_id = v_g;
        elsif exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = v_g) then
            select first_name || ' ' || last_name into v_bad from public.gymnasts where id = v_g;
            raise exception '% is already on a team in this league', coalesce(v_bad, 'That gymnast') using errcode = 'check_violation';
        end if;
        if v_to is not null and not exists (select 1 from public.league_members where id = v_to and league_id = p_league) then
            raise exception 'That team is not in this league' using errcode = 'check_violation';
        end if;
    end loop;
    for m in select * from jsonb_array_elements(p_moves) loop
        v_to := nullif(m->>'to_member_id', '')::bigint;
        if v_to is not null then
            insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id)
            values (p_league, v_to, (m->>'gymnast_id')::bigint);
        end if;
    end loop;
    perform public.end_roster_tx();
    return v_tx;
end $$;
grant execute on function public.commissioner_roster_move(bigint, jsonb, text) to authenticated;

-- ===== Waiver wire ============================================================
create table if not exists public.waiver_runs (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    scheduled_for timestamptz,
    request_id uuid unique,
    triggered_by uuid references auth.users (id) on delete set null,
    started_at timestamptz not null default now(),
    finished_at timestamptz,
    awarded int not null default 0,
    failed int not null default 0,
    log jsonb not null default '[]'::jsonb,
    unique (league_id, scheduled_for)
);
alter table public.waiver_runs enable row level security;
drop policy if exists "Waiver runs are readable" on public.waiver_runs;
create policy "Waiver runs are readable" on public.waiver_runs for select using (true);

create table if not exists public.waiver_claims (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    add_gymnast_id bigint not null references public.gymnasts (id) on delete cascade,
    drop_gymnast_id bigint references public.gymnasts (id) on delete cascade,
    rank int not null default 1,
    status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'invalid', 'cancelled')),
    result_note text,
    run_id bigint references public.waiver_runs (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists waiver_claims_pending on public.waiver_claims (league_id, status, league_member_id, rank);
create unique index if not exists waiver_claims_one_pending_pair
    on public.waiver_claims (league_member_id, add_gymnast_id, coalesce(drop_gymnast_id, 0)) where status = 'pending';
alter table public.waiver_claims enable row level security;
-- Claims are private to their team until processed; results show in history.
drop policy if exists "Own claims are readable" on public.waiver_claims;
create policy "Own claims are readable" on public.waiver_claims for select using (
    exists (select 1 from public.league_members m where m.id = waiver_claims.league_member_id and m.user_id = auth.uid()));

-- Next scheduled processing time for a league at or after p_at (ET day + 11:59 PM).
create or replace function public.waiver_slot(p_day text, p_at timestamptz, p_next boolean)
returns timestamptz language plpgsql stable set search_path = public, pg_temp as $$
declare
    v_dow int := case split_part(coalesce(p_day, 'wed_2359'), '_', 1)
        when 'mon' then 0 when 'tue' then 1 when 'wed' then 2 when 'thu' then 3
        when 'fri' then 4 when 'sat' then 5 when 'sun' then 6 else 2 end;
    v_local timestamp := p_at at time zone 'America/New_York';
    v_slot timestamptz := ((date_trunc('week', v_local) + v_dow * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York';
begin
    if p_next then
        if v_slot <= p_at then v_slot := ((date_trunc('week', v_local) + (v_dow + 7) * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York'; end if;
    else
        if v_slot > p_at then v_slot := ((date_trunc('week', v_local) + (v_dow - 7) * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York'; end if;
    end if;
    return v_slot;
end $$;

create or replace function public.next_waiver_run(p_league bigint)
returns timestamptz language sql stable security definer set search_path = public, pg_temp as $$
    select public.waiver_slot(l.waiver_process_day,
                              greatest(public.app_now(), public.lineup_lock_at(public.current_season(), 1)), true)
      from public.leagues l where l.id = p_league and l.trade_mode = 'waiver'
$$;
grant execute on function public.next_waiver_run(bigint) to anon, authenticated;

-- Base waiver order: reverse draft order (last pick claims first). Draft
-- position defaults to join order when the commissioner hasn't set one.
create or replace function public.waiver_base_order(p_league bigint)
returns bigint[] language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(array_agg(id order by coalesce(draft_position, 100000) desc, id desc), '{}')
      from public.league_members where league_id = p_league
$$;
grant execute on function public.waiver_base_order(bigint) to anon, authenticated;

-- Turn order inside processing round p_round (1-based), per league setting:
-- fixed = same order every round, snake = reverses every other round,
-- rotating = first team moves to the back each round.
create or replace function public.waiver_round_order(p_base bigint[], p_method text, p_round int)
returns bigint[] language plpgsql immutable as $$
declare n int := coalesce(array_length(p_base, 1), 0); k int; v bigint[];
begin
    if n = 0 then return p_base; end if;
    if p_method = 'reverse_snake' and p_round % 2 = 0 then
        select array_agg(p_base[i] order by i desc) into v from generate_subscripts(p_base, 1) i;
        return v;
    elsif p_method = 'reverse_rotating' then
        k := (p_round - 1) % n;
        return p_base[k + 1:n] || p_base[1:k];
    end if;
    return p_base;
end $$;

create or replace function public.validate_waiver_claim()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_league public.leagues; v_owner uuid; v_pending int;
begin
    if tg_op = 'UPDATE' and old.status <> 'pending' then
        raise exception 'This claim was already processed' using errcode = 'check_violation';
    end if;
    if coalesce(current_setting('gymcord.privileged', true), '') = 'on' then
        new.updated_at := now();
        return new;
    end if;
    select * into v_league from public.leagues where id = new.league_id;
    select user_id into v_owner from public.league_members where id = new.league_member_id and league_id = new.league_id;
    if v_owner is null or v_owner <> auth.uid() then
        raise exception 'You can only file claims for your own team' using errcode = '42501';
    end if;
    if v_league.trade_mode <> 'waiver' then
        raise exception 'This league does not use the waiver wire' using errcode = 'check_violation';
    end if;
    if new.status not in ('pending', 'cancelled') then
        raise exception 'Claims can only be filed or cancelled' using errcode = 'check_violation';
    end if;
    if new.status = 'pending' then
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then
            raise exception 'That gymnast is already on a team in this league' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from public.gymnasts where id = new.add_gymnast_id and active) then
            raise exception 'That gymnast is not in the player pool' using errcode = 'check_violation';
        end if;
        if new.drop_gymnast_id is not null and not exists (
            select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = new.drop_gymnast_id) then
            raise exception 'You can only drop a gymnast on your roster' using errcode = 'check_violation';
        end if;
        select count(*) into v_pending from public.waiver_claims
         where league_member_id = new.league_member_id and status = 'pending' and id <> coalesce(new.id, -1);
        if v_pending >= 15 then
            raise exception 'You can have up to 15 pending claims' using errcode = 'check_violation';
        end if;
    end if;
    new.updated_at := now();
    return new;
end $$;
drop trigger if exists waiver_claims_validate on public.waiver_claims;
create trigger waiver_claims_validate before insert or update on public.waiver_claims
    for each row execute function public.validate_waiver_claim();

drop policy if exists "Own claims can be filed" on public.waiver_claims;
create policy "Own claims can be filed" on public.waiver_claims for insert with check (
    exists (select 1 from public.league_members m where m.id = waiver_claims.league_member_id and m.user_id = auth.uid()));
drop policy if exists "Own pending claims can be edited" on public.waiver_claims;
create policy "Own pending claims can be edited" on public.waiver_claims for update using (
    status = 'pending' and exists (select 1 from public.league_members m where m.id = waiver_claims.league_member_id and m.user_id = auth.uid()));
drop policy if exists "Own pending claims can be deleted" on public.waiver_claims;
create policy "Own pending claims can be deleted" on public.waiver_claims for delete using (
    status = 'pending' and exists (select 1 from public.league_members m where m.id = waiver_claims.league_member_id and m.user_id = auth.uid()));

-- Commissioner view: pending claim counts per team, never the details (PRD 9.4.6).
create or replace function public.waiver_pending_counts(p_league bigint)
returns table (league_member_id bigint, pending int) language sql stable security definer set search_path = public, pg_temp as $$
    select m.id, count(c.id)::int from public.league_members m
      left join public.waiver_claims c on c.league_member_id = m.id and c.status = 'pending'
     where m.league_id = p_league
       and (exists (select 1 from public.league_members me where me.league_id = p_league and me.user_id = auth.uid()) or public.is_admin())
     group by m.id
$$;
grant execute on function public.waiver_pending_counts(bigint) to authenticated;

-- Core processing. Rounds: each team, in round order, gets its best still-valid
-- claim (one per round). A claim is valid when the gymnast is still free, the
-- drop is still on the roster, and the roster stays within its size. Rounds
-- repeat until a round awards nothing. Claims that can never succeed are
-- closed with a reason. Each award is one atomic add+drop.
create or replace function public.run_waivers_internal(p_league bigint, p_scheduled_for timestamptz, p_request uuid, p_actor uuid)
returns bigint language plpgsql security definer set search_path = public as $$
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
                -- Gymnast already taken?
                select m.team_name into v_taken_by from public.roster_gymnasts r join public.league_members m on m.id = r.league_member_id
                 where r.league_id = p_league and r.gymnast_id = c.add_gymnast_id;
                if v_taken_by is not null then
                    update public.waiver_claims set status = 'lost', result_note = 'Claimed by ' || v_taken_by, run_id = v_run where id = c.id;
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
                -- Award: drop then add, as one logged transaction.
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
                -- Other pending claims that drop the same gymnast can no longer happen.
                if c.drop_gymnast_id is not null then
                    update public.waiver_claims set status = 'invalid', result_note = 'That drop was used by a claim that won', run_id = v_run
                     where league_member_id = v_member and status = 'pending' and drop_gymnast_id = c.drop_gymnast_id;
                end if;
                exit; -- one award per team per round
            end loop;
        end loop;
        exit when v_awarded_in_round = 0 or v_round > 200;
    end loop;

    perform set_config('gymcord.privileged', '', true);
    update public.waiver_runs set finished_at = now(), awarded = v_awarded, failed = v_failed, log = v_log where id = v_run;
    return v_run;
end $$;
revoke execute on function public.run_waivers_internal(bigint, timestamptz, uuid, uuid) from public, anon, authenticated;

-- Commissioner "Process waivers now". p_request is generated once per button
-- press on the client, so a double tap or a retry never runs twice.
create or replace function public.process_waivers_now(p_league bigint, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_run public.waiver_runs; v_id bigint;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the commissioner can process waivers' using errcode = '42501';
    end if;
    if not exists (select 1 from public.leagues where id = p_league and trade_mode = 'waiver') then
        raise exception 'This league does not use the waiver wire' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtext('waivers'), p_league::int);
    select * into v_run from public.waiver_runs where request_id = p_request;
    if found then
        return jsonb_build_object('run_id', v_run.id, 'awarded', v_run.awarded, 'failed', v_run.failed, 'repeat', true);
    end if;
    v_id := public.run_waivers_internal(p_league, null, p_request, auth.uid());
    select * into v_run from public.waiver_runs where id = v_id;
    return jsonb_build_object('run_id', v_run.id, 'awarded', v_run.awarded, 'failed', v_run.failed, 'repeat', false);
end $$;
grant execute on function public.process_waivers_now(bigint, uuid) to authenticated;

-- Scheduled processing (pg_cron every 5 minutes). Real clock only: a league
-- runs once per scheduled slot, and only after Week 1 has locked.
create or replace function public.process_due_waivers()
returns int language plpgsql security definer set search_path = public as $$
declare l record; v_slot timestamptz; n int := 0;
begin
    for l in select * from public.leagues where trade_mode = 'waiver' loop
        v_slot := public.waiver_slot(l.waiver_process_day, now(), false);
        continue when v_slot < public.lineup_lock_at(public.current_season(), 1);
        continue when v_slot < now() - interval '3 days'; -- don't replay ancient slots
        continue when exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot);
        perform pg_advisory_xact_lock(hashtext('waivers'), l.id::int);
        continue when exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot);
        perform public.run_waivers_internal(l.id, v_slot, null, null);
        n := n + 1;
    end loop;
    return n;
end $$;
revoke execute on function public.process_due_waivers() from public, anon, authenticated;

-- ===== League settings (commissioner) ========================================
create or replace function public.update_league_settings(p_league bigint, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
    v_league public.leagues;
    v_season int := public.current_season();
    v_next_week int;
    v_max_roster int;
    v_new_up int; v_new_count int; v_new_size int;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the commissioner can change league settings' using errcode = '42501';
    end if;
    select * into v_league from public.leagues where id = p_league for update;

    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);
    v_new_up := coalesce((p_patch->>'up_count')::int, v_league.up_count);
    v_new_count := coalesce((p_patch->>'count_score')::int, v_league.count_score);

    select coalesce(max(cnt), 0) into v_max_roster from (
        select count(*) cnt from public.roster_gymnasts where league_id = p_league group by league_member_id) t;
    if v_new_size < v_max_roster then
        raise exception 'Roster size can''t go below % because a team already has % gymnasts', v_max_roster, v_max_roster using errcode = 'check_violation';
    end if;
    if v_new_size < 5 or v_new_size > 50 then raise exception 'Roster size must be 5 to 50' using errcode = 'check_violation'; end if;
    if v_new_up < 1 or v_new_up > v_new_size then raise exception 'UP must be between 1 and the roster size' using errcode = 'check_violation'; end if;
    if v_new_count < 1 or v_new_count > v_new_up then raise exception 'COUNT must be between 1 and UP' using errcode = 'check_violation'; end if;
    if p_patch ? 'name' and coalesce(length(trim(p_patch->>'name')), 0) < 2 then
        raise exception 'League name is too short' using errcode = 'check_violation';
    end if;

    -- Scoring changes take effect from the next week that hasn't locked.
    if (v_new_up <> v_league.up_count or v_new_count <> v_league.count_score) and public.rosters_locked() then
        v_next_week := public.current_lineup_week(v_season);
        if not exists (select 1 from public.league_scoring_periods where league_id = p_league and season_year = v_season) then
            insert into public.league_scoring_periods (league_id, season_year, from_week, up_count, count_score)
            values (p_league, v_season, 1, v_league.up_count, v_league.count_score);
        end if;
        insert into public.league_scoring_periods (league_id, season_year, from_week, up_count, count_score)
        values (p_league, v_season, v_next_week, v_new_up, v_new_count)
        on conflict (league_id, season_year, from_week) do update set up_count = excluded.up_count, count_score = excluded.count_score;
        -- Lowering UP: trim the newest extra picks in weeks that haven't locked.
        if v_new_up < v_league.up_count then
            delete from public.lineup_selections ls using (
                select id, row_number() over (partition by league_member_id, season_year, week_number, event order by created_at, id) rn
                  from public.lineup_selections
                 where league_id = p_league and season_year = v_season and week_number >= v_next_week) x
             where ls.id = x.id and x.rn > v_new_up;
        end if;
    elsif v_new_up < v_league.up_count then
        delete from public.lineup_selections ls using (
            select id, row_number() over (partition by league_member_id, season_year, week_number, event order by created_at, id) rn
              from public.lineup_selections where league_id = p_league and season_year = v_season) x
         where ls.id = x.id and x.rn > v_new_up;
    end if;

    update public.leagues set
        name = coalesce(nullif(trim(p_patch->>'name'), ''), name),
        league_icon = coalesce(p_patch->>'league_icon', league_icon),
        roster_size = v_new_size,
        up_count = v_new_up,
        count_score = v_new_count,
        trade_mode = coalesce(p_patch->>'trade_mode', trade_mode),
        waiver_process_day = coalesce(p_patch->>'waiver_process_day', waiver_process_day),
        waiver_priority = coalesce(p_patch->>'waiver_priority', waiver_priority),
        late_roster_adds = coalesce((p_patch->>'late_roster_adds')::boolean, late_roster_adds),
        theme_text = case when p_patch ? 'theme_text' then nullif(trim(p_patch->>'theme_text'), '') else theme_text end,
        other_trade_rules = case when p_patch ? 'other_trade_rules' then nullif(trim(p_patch->>'other_trade_rules'), '') else other_trade_rules end,
        settings_updated_at = now()
     where id = p_league;

    -- Switching away from waivers closes any pending claims.
    if coalesce(p_patch->>'trade_mode', v_league.trade_mode) <> 'waiver' then
        perform set_config('gymcord.privileged', 'on', true);
        update public.waiver_claims set status = 'cancelled', result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending';
        perform set_config('gymcord.privileged', '', true);
    end if;
end $$;
grant execute on function public.update_league_settings(bigint, jsonb) to authenticated;

-- Commissioner sets draft order (also the base waiver order, reversed).
create or replace function public.set_draft_order(p_league bigint, p_member_ids bigint[])
returns void language plpgsql security definer set search_path = public as $$
declare i int;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the commissioner can set the draft order' using errcode = '42501';
    end if;
    if (select count(*) from public.league_members where league_id = p_league) <> coalesce(array_length(p_member_ids, 1), 0)
       or exists (select 1 from unnest(p_member_ids) x where x not in (select id from public.league_members where league_id = p_league)) then
        raise exception 'The order has to list every team exactly once' using errcode = 'check_violation';
    end if;
    for i in 1 .. array_length(p_member_ids, 1) loop
        update public.league_members set draft_position = i where id = p_member_ids[i] and league_id = p_league;
    end loop;
end $$;
grant execute on function public.set_draft_order(bigint, bigint[]) to authenticated;

-- ===== Autodraft ==============================================================
create table if not exists public.draft_list_entries (
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    gymnast_id bigint not null references public.gymnasts (id) on delete cascade,
    rank int not null,
    primary key (league_member_id, gymnast_id)
);
alter table public.draft_list_entries enable row level security;
drop policy if exists "Own draft list" on public.draft_list_entries;
create policy "Own draft list" on public.draft_list_entries for all
    using (exists (select 1 from public.league_members m where m.id = draft_list_entries.league_member_id and m.user_id = auth.uid()))
    with check (exists (select 1 from public.league_members m where m.id = draft_list_entries.league_member_id and m.user_id = auth.uid()));

-- Picks in turn order (snake / rotating / fixed by draft position) from each
-- team's list; once a list runs dry, the best available gymnast by season
-- average is picked for them. Fills every roster to full.
create or replace function public.run_autodraft_internal(p_league bigint)
returns int language plpgsql security definer set search_path = public as $$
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
            select d.gymnast_id into v_pick from public.draft_list_entries d join public.gymnasts g on g.id = d.gymnast_id and g.active
             where d.league_member_id = v_member
               and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = d.gymnast_id)
             order by d.rank limit 1;
            if v_pick is null then
                select g.id into v_pick from public.gymnasts g
                 where g.active and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
                 order by g.season_average desc nulls last, g.id limit 1;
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
end $$;
revoke execute on function public.run_autodraft_internal(bigint) from public, anon, authenticated;

create or replace function public.run_autodraft_now(p_league bigint)
returns int language plpgsql security definer set search_path = public as $$
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the commissioner can start the draft' using errcode = '42501';
    end if;
    if not exists (select 1 from public.leagues where id = p_league and draft_style = 'autodraft') then
        raise exception 'This league does not use autodraft' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtext('autodraft'), p_league::int);
    return public.run_autodraft_internal(p_league);
end $$;
grant execute on function public.run_autodraft_now(bigint) to authenticated;

create or replace function public.process_due_autodrafts()
returns int language plpgsql security definer set search_path = public as $$
declare l record; n int := 0;
begin
    for l in select id from public.leagues where draft_style = 'autodraft' and autodraft_completed_at is null
               and autodraft_start_at is not null and autodraft_start_at <= now() loop
        perform pg_advisory_xact_lock(hashtext('autodraft'), l.id::int);
        perform public.run_autodraft_internal(l.id);
        n := n + 1;
    end loop;
    return n;
end $$;
revoke execute on function public.process_due_autodrafts() from public, anon, authenticated;

-- ===== Admin tools ===========================================================
create or replace function public.admin_set_injury(p_gymnast bigint, p_status text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    if p_status not in ('healthy', 'short_term', 'long_term') then
        raise exception 'Unknown injury status' using errcode = 'check_violation';
    end if;
    update public.gymnasts set injury_status = p_status,
        injury_note = case when p_status = 'healthy' then null else nullif(trim(p_note), '') end
     where id = p_gymnast;
end $$;
grant execute on function public.admin_set_injury(bigint, text, text) to authenticated;

-- p_meet: { id?, season_year, meet_date, meet_time?, name?, host_team_id?, team_ids: [..] }
create or replace function public.admin_save_meet(p_meet jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p_meet->>'id', '')::bigint; t bigint;
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    if jsonb_array_length(coalesce(p_meet->'team_ids', '[]'::jsonb)) < 1 then
        raise exception 'A meet needs at least one school' using errcode = 'check_violation';
    end if;
    if v_id is null then
        insert into public.ncaa_meets (id, season_year, meet_date, meet_time, name, venue, host_team_id, external_id)
        values ((select coalesce(max(id), 0) + 1 from public.ncaa_meets),
                coalesce((p_meet->>'season_year')::int, public.season_year_for_meet_date((p_meet->>'meet_date')::date)),
                (p_meet->>'meet_date')::date, nullif(p_meet->>'meet_time', ''),
                nullif(p_meet->>'name', ''), nullif(p_meet->>'venue', ''), nullif(p_meet->>'host_team_id', '')::bigint, 'admin')
        returning id into v_id;
    else
        update public.ncaa_meets set meet_date = (p_meet->>'meet_date')::date,
            meet_time = nullif(p_meet->>'meet_time', ''),
            name = nullif(p_meet->>'name', ''),
            venue = nullif(p_meet->>'venue', ''),
            host_team_id = nullif(p_meet->>'host_team_id', '')::bigint,
            updated_at = now()
         where id = v_id;
        delete from public.ncaa_meet_teams where meet_id = v_id;
    end if;
    for t in select (x)::bigint from jsonb_array_elements_text(p_meet->'team_ids') x loop
        insert into public.ncaa_meet_teams (meet_id, ncaa_team_id) values (v_id, t) on conflict do nothing;
    end loop;
    return v_id;
end $$;
grant execute on function public.admin_save_meet(jsonb) to authenticated;

create or replace function public.admin_delete_meet(p_meet bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    delete from public.ncaa_meet_teams where meet_id = p_meet;
    delete from public.ncaa_meets where id = p_meet;
end $$;
grant execute on function public.admin_delete_meet(bigint) to authenticated;

drop policy if exists "Admins can read feedback" on public.feedback;
create policy "Admins can read feedback" on public.feedback for select using (public.is_admin());
drop policy if exists "Admins can update feedback" on public.feedback;
create policy "Admins can update feedback" on public.feedback for update using (public.is_admin()) with check (public.is_admin());
