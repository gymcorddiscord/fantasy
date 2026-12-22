-- Live drafts between real players: teams take turns on a clock, everyone sees the same draft.
-- Adds a third draft style ('live'). Existing leagues and the existing functions' behavior for them don't change.
--
-- How it fits together:
--   * live_drafts has one row per draft, live_draft_picks one row per pick, live_draft_seats one row per team
--     (autopick, last seen). Nobody reads or writes them directly: everything goes through the functions below.
--   * Every change locks the league row first, so two people acting at once are handled one after the other, and
--     p_n (the number of picks the caller saw) turns the slower one away instead of giving it the next turn.
--   * Each pick writes the real roster row straight away. Until the draft is finished nothing else can change
--     rosters in that league.
--   * Browsers call live_draft_sync every couple of seconds. Whoever calls it first after a clock runs out makes
--     that team's automatic pick. A job every minute does the same if nobody has the page open.

alter table public.leagues drop constraint if exists leagues_draft_style_check;
alter table public.leagues add constraint leagues_draft_style_check
    check (draft_style in ('previously_drafted', 'autodraft', 'live'));

create table if not exists public.live_drafts (
    league_id    bigint primary key references public.leagues(id) on delete cascade,
    phase        text not null default 'lobby' check (phase in ('lobby', 'live', 'done')),
    team_ids     bigint[] not null default '{}',     -- draft order, fixed when the draft starts
    turn_order   text not null default 'snake' check (turn_order in ('snake', 'rotating', 'fixed')),
    rounds       int not null default 0,
    seconds      int not null default 60 check (seconds between 15 and 600),
    n            int not null default 0,             -- picks made so far
    undos        int not null default 0,             -- goes up on every undo, so browsers know to reload the picks
    turn_ends_at timestamptz,                        -- when the team's full clock runs out; null while paused
    auto_at      timestamptz,                        -- when the site picks: turn_ends_at, or sooner on autopick
    paused_ms    int,                                -- time left when paused; null while running
    tx_id        bigint references public.league_transactions(id) on delete set null,
    started_at   timestamptz,
    completed_at timestamptz
);
create index if not exists live_drafts_due on public.live_drafts (auto_at) where phase = 'live' and auto_at is not null;

create table if not exists public.live_draft_picks (
    league_id        bigint not null references public.live_drafts(league_id) on delete cascade,
    n                int not null,                   -- 0 for the first pick
    league_member_id bigint references public.league_members(id) on delete set null,
    gymnast_id       bigint references public.gymnasts(id) on delete set null, -- null: the turn was skipped
    auto             boolean not null default false,
    timed_out        boolean not null default false,
    picked_at        timestamptz not null default now(),
    primary key (league_id, n),
    unique (league_id, gymnast_id)
);
create index if not exists live_draft_picks_member on public.live_draft_picks (league_member_id);
create index if not exists live_draft_picks_gymnast on public.live_draft_picks (gymnast_id);

create table if not exists public.live_draft_seats (
    league_member_id bigint primary key references public.league_members(id) on delete cascade,
    autopick         boolean not null default false,
    missed           int not null default 0,         -- turns in a row the clock ran out on
    seen_at          timestamptz
);

alter table public.live_drafts enable row level security;
alter table public.live_draft_picks enable row level security;
alter table public.live_draft_seats enable row level security;
revoke all on public.live_drafts, public.live_draft_picks, public.live_draft_seats from anon, authenticated;

-- ---------- Inside helpers (not callable from the site) ----------

-- The team making pick p_n (0 for the first). Same turn order as run_autodraft_internal.
create or replace function public.live_draft_team(d public.live_drafts, p_n int)
returns bigint language sql immutable set search_path to 'public' as $$
    select d.team_ids[1 + case
        when d.turn_order = 'snake' and (p_n / t) % 2 = 1 then t - 1 - p_n % t
        when d.turn_order = 'rotating' then (p_n % t + p_n / t) % t
        else p_n % t end]
      from (select cardinality(d.team_ids) t) x
     where t > 0 and p_n < t * d.rounds
$$;

-- Starts the clock for whoever is up. Teams on autopick get a few seconds, so everyone can follow along.
create or replace function public.live_draft_set_clock(p_league bigint, p_ms int)
returns void language sql security definer set search_path to 'public' as $$
    update public.live_drafts d
       set paused_ms = null,
           turn_ends_at = clock_timestamp() + p_ms * interval '1 millisecond',
           auto_at = clock_timestamp() + case
               when (select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n))
               then least(p_ms, 3000) else p_ms end * interval '1 millisecond'
     where d.league_id = p_league
$$;

-- Records one pick (null = skipped turn), puts her on the roster and moves to the next turn. Call with the league locked.
create or replace function public.live_draft_apply(p_league bigint, p_gymnast bigint, p_auto boolean, p_timed_out boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    v_team bigint;
begin
    select * into d from public.live_drafts where league_id = p_league for update;
    v_team := public.live_draft_team(d, d.n);
    if not exists (select 1 from public.league_members where id = v_team) then
        v_team := null;
        p_gymnast := null;
    end if;
    if p_gymnast is not null then
        perform set_config('gymcord.tx_id', coalesce(d.tx_id::text, ''), true);
        perform set_config('gymcord.privileged', 'on', true);
        perform set_config('gymcord.live_draft', 'on', true);
        insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, v_team, p_gymnast);
        perform set_config('gymcord.live_draft', '', true);
        perform public.end_roster_tx();
    end if;
    insert into public.live_draft_picks (league_id, n, league_member_id, gymnast_id, auto, timed_out)
    values (p_league, d.n, v_team, p_gymnast, p_auto, p_timed_out);

    if d.n + 1 >= cardinality(d.team_ids) * d.rounds then
        update public.live_drafts
           set n = d.n + 1, phase = 'done', turn_ends_at = null, auto_at = null, paused_ms = null, completed_at = now()
         where league_id = p_league;
        update public.leagues set autodraft_completed_at = now() where id = p_league;
    else
        update public.live_drafts set n = d.n + 1 where league_id = p_league;
        if d.paused_ms is null then
            perform public.live_draft_set_clock(p_league, d.seconds * 1000);
        else
            -- A pick made while paused leaves the draft paused, with a full clock for the next team.
            update public.live_drafts set paused_ms = d.seconds * 1000 where league_id = p_league;
        end if;
    end if;
end $$;

-- Makes the automatic pick for the team that's up: top of their draft list, else the best healthy gymnast left.
create or replace function public.live_draft_autopick(p_league bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    v_team bigint;
    v_pick bigint;
    v_on boolean;
begin
    select * into d from public.live_drafts where league_id = p_league;
    v_team := public.live_draft_team(d, d.n);
    v_on := coalesce((select autopick from public.live_draft_seats where league_member_id = v_team), false);
    select e.gymnast_id into v_pick
      from public.draft_list_entries e join public.gymnasts g on g.id = e.gymnast_id and g.active
     where e.league_member_id = v_team
       and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = e.gymnast_id)
     order by e.rank limit 1;
    if v_pick is null then
        select g.id into v_pick from public.gymnasts g
         where g.active and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
         order by (g.injury_status = 'healthy') desc, g.season_average desc nulls last, g.id limit 1;
    end if;
    perform public.live_draft_apply(p_league, v_pick, true, not v_on);
    -- Two missed turns in a row: that player is away, so stop making everyone wait out their clock.
    if not v_on and exists (select 1 from public.league_members where id = v_team) then
        insert into public.live_draft_seats (league_member_id, missed) values (v_team, 1)
        on conflict (league_member_id) do update
            set missed = live_draft_seats.missed + 1, autopick = live_draft_seats.missed + 1 >= 2;
    end if;
end $$;

-- The draft as the caller sees it, with the picks from p_have on (all of them after an undo).
create or replace function public.live_draft_view(p_league bigint, p_have int, p_undos int)
returns jsonb language sql stable security definer set search_path to 'public' as $$
    select jsonb_build_object(
        'now', floor(extract(epoch from clock_timestamp()) * 1000),
        'phase', coalesce(d.phase, 'lobby'),
        'teams', case when coalesce(d.phase, 'lobby') = 'lobby'
                 then coalesce((select jsonb_agg(m.id order by coalesce(m.draft_position, 100000), m.id)
                                  from public.league_members m where m.league_id = l.id and m.is_playing), '[]')
                 else to_jsonb(d.team_ids) end,
        'order', case when coalesce(d.phase, 'lobby') = 'lobby' then coalesce(l.draft_order, 'snake') else d.turn_order end,
        'rounds', case when coalesce(d.phase, 'lobby') = 'lobby' then l.roster_size else d.rounds end,
        'seconds', coalesce(d.seconds, 60),
        'n', coalesce(d.n, 0),
        'undos', coalesce(d.undos, 0),
        'ends_at', floor(extract(epoch from d.auto_at) * 1000),
        'paused_ms', d.paused_ms,
        'autopick', coalesce((select s.autopick from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                               where m.league_id = l.id and m.user_id = auth.uid()), false),
        'here', coalesce((select jsonb_agg(m.id) from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                           where m.league_id = l.id and s.seen_at > now() - interval '40 seconds'), '[]'),
        'from', x.from_n,
        'picks', coalesce((select jsonb_agg(jsonb_build_array(p.league_member_id, p.gymnast_id, p.auto) order by p.n)
                             from public.live_draft_picks p where p.league_id = l.id and p.n >= x.from_n), '[]'))
      from public.leagues l
      left join public.live_drafts d on d.league_id = l.id
      cross join lateral (select case when p_undos is distinct from coalesce(d.undos, 0) or p_have is null or p_have > coalesce(d.n, 0)
                                      then 0 else greatest(p_have, 0) end from_n) x
     where l.id = p_league
$$;

-- Locks the league, so draft changes happen one at a time, and checks it has a live draft.
create or replace function public.live_draft_lock(p_league bigint, p_host_only boolean)
returns public.live_drafts language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    v_style text;
begin
    if auth.uid() is null then raise exception 'Log in to join the draft' using errcode = '42501'; end if;
    if p_host_only and not public.is_commissioner(p_league) then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    select draft_style into v_style from public.leagues where id = p_league for no key update;
    if v_style is distinct from 'live' then
        raise exception 'This league doesn''t have a live draft' using errcode = 'check_violation';
    end if;
    insert into public.live_drafts (league_id) values (p_league) on conflict do nothing;
    select * into d from public.live_drafts where league_id = p_league;
    return d;
end $$;

-- ---------- What the site calls ----------

-- Read the draft. Also makes any automatic pick that's due, and with p_here notes that this player is in the draft room.
create or replace function public.live_draft_sync(p_league bigint, p_have int default null, p_undos int default null, p_here boolean default true)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_member bigint;
begin
    if auth.uid() is null then raise exception 'Log in to join the draft' using errcode = '42501'; end if;
    -- One second of grace, so a tap at 0:00 still counts.
    if exists (select 1 from public.live_drafts where league_id = p_league and phase = 'live' and auto_at < clock_timestamp() - interval '1 second') then
        perform 1 from public.leagues where id = p_league for no key update;
        -- Checked again now that the league is locked: someone else may have just made this pick.
        if exists (select 1 from public.live_drafts where league_id = p_league and phase = 'live' and auto_at < clock_timestamp() - interval '1 second') then
            perform public.live_draft_autopick(p_league);
        end if;
    end if;
    -- After the pick, never before: holding a team row while waiting for the league lock would deadlock.
    select m.id into v_member from public.league_members m join public.leagues l on l.id = m.league_id
     where p_here and m.league_id = p_league and m.user_id = auth.uid() and m.is_playing and l.draft_style = 'live' and l.autodraft_completed_at is null;
    if v_member is not null then
        insert into public.live_draft_seats (league_member_id, seen_at) values (v_member, now())
        on conflict (league_member_id) do update set seen_at = now()
          where live_draft_seats.seen_at is null or live_draft_seats.seen_at < now() - interval '15 seconds';
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

-- Host, before the draft starts: team order, turn order and time for each pick. Leave out what isn't changing.
create or replace function public.live_draft_settings(p_league bigint, p_member_ids bigint[] default null, p_order text default null, p_seconds int default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then raise exception 'The draft has already started' using errcode = 'check_violation'; end if;
    if p_member_ids is not null then perform public.set_draft_order(p_league, p_member_ids); end if;
    if p_order is not null then update public.leagues set draft_order = p_order where id = p_league; end if;
    if p_seconds is not null then update public.live_drafts set seconds = p_seconds where league_id = p_league; end if;
    return public.live_draft_view(p_league, null, null);
end $$;

create or replace function public.live_draft_start(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    v_teams bigint[];
    v_tx bigint;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then return public.live_draft_view(p_league, null, null); end if;
    select array_agg(id order by coalesce(draft_position, 100000), id) into v_teams
      from public.league_members where league_id = p_league and is_playing;
    if coalesce(cardinality(v_teams), 0) < 2 then
        raise exception 'You need at least two teams to draft' using errcode = 'check_violation';
    end if;
    v_tx := public.begin_roster_tx(p_league, 'autodraft', 'Live draft');
    perform public.end_roster_tx();
    update public.live_drafts x
       set phase = 'live', team_ids = v_teams, turn_order = coalesce(l.draft_order, 'snake'), rounds = l.roster_size, tx_id = v_tx, started_at = now()
      from public.leagues l where x.league_id = p_league and l.id = p_league;
    perform public.live_draft_set_clock(p_league, d.seconds * 1000);
    return public.live_draft_view(p_league, null, null);
end $$;

-- Pick for the team that's up: your own team, or any team if you're the host. p_n is how many picks you saw made.
create or replace function public.live_draft_pick(p_league bigint, p_n int, p_gymnast bigint, p_have int default null, p_undos int default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    v_team bigint;
    v_mine boolean;
    v_name text;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    v_team := public.live_draft_team(d, d.n);
    v_mine := exists (select 1 from public.league_members where id = v_team and user_id = auth.uid());
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    if not v_mine and not public.is_commissioner(p_league) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null and not public.is_commissioner(p_league) then
        raise exception 'The draft is paused' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = p_gymnast;
        raise exception '% is already taken. Pick someone else.', v_name using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.gymnasts where id = p_gymnast and active) then
        raise exception 'That gymnast can''t be drafted' using errcode = 'check_violation';
    end if;
    perform public.live_draft_apply(p_league, p_gymnast, false, false);
    if v_mine then
        update public.live_draft_seats set missed = 0 where league_member_id = v_team;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

create or replace function public.live_draft_pause(p_league bigint, p_paused boolean, p_have int default null, p_undos int default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase = 'live' and p_paused and d.paused_ms is null then
        update public.live_drafts
           set paused_ms = greatest(1000, extract(epoch from turn_ends_at - clock_timestamp()) * 1000)::int, turn_ends_at = null, auto_at = null
         where league_id = p_league;
    elsif d.phase = 'live' and not p_paused and d.paused_ms is not null then
        perform public.live_draft_set_clock(p_league, d.paused_ms);
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

-- Host: take back the last pick. The draft pauses, so the host can sort things out before the clock runs again.
create or replace function public.live_draft_undo(p_league bigint, p_n int)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    p public.live_draft_picks;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    -- A double tap takes back one pick, not two.
    if d.n = 0 or p_n is distinct from d.n then return public.live_draft_view(p_league, null, null); end if;
    delete from public.live_draft_picks where league_id = p_league and n = d.n - 1 returning * into p;
    if p.gymnast_id is not null then
        perform set_config('gymcord.tx_id', coalesce(d.tx_id::text, ''), true);
        perform set_config('gymcord.privileged', 'on', true);
        perform set_config('gymcord.live_draft', 'on', true);
        delete from public.roster_gymnasts where league_id = p_league and gymnast_id = p.gymnast_id;
        perform set_config('gymcord.live_draft', '', true);
        perform public.end_roster_tx();
        delete from public.league_transaction_items where transaction_id = d.tx_id and gymnast_id = p.gymnast_id;
    end if;
    update public.live_drafts
       set n = d.n - 1, undos = d.undos + 1, turn_ends_at = null, auto_at = null, paused_ms = d.seconds * 1000
     where league_id = p_league;
    return public.live_draft_view(p_league, null, null);
end $$;

-- Turn autopick on or off for your own team.
create or replace function public.live_draft_set_autopick(p_league bigint, p_on boolean, p_have int default null, p_undos int default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
    d public.live_drafts;
    v_member bigint;
begin
    d := public.live_draft_lock(p_league, false);
    select id into v_member from public.league_members where league_id = p_league and user_id = auth.uid() and is_playing;
    if v_member is null then raise exception 'You don''t have a team in this league' using errcode = '42501'; end if;
    insert into public.live_draft_seats (league_member_id, autopick, missed) values (v_member, p_on, 0)
    on conflict (league_member_id) do update set autopick = excluded.autopick, missed = 0;
    if d.phase = 'live' and d.paused_ms is null and public.live_draft_team(d, d.n) = v_member then
        update public.live_drafts
           set auto_at = case when p_on then least(turn_ends_at, clock_timestamp() + interval '3 seconds') else turn_ends_at end
         where league_id = p_league;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

-- Replace your draft list in one go, so a clock running out never catches it half saved.
create or replace function public.save_draft_list(p_member bigint, p_gymnast_ids bigint[])
returns void language plpgsql security definer set search_path to 'public' as $$
begin
    if not exists (select 1 from public.league_members where id = p_member and user_id = auth.uid()) then
        raise exception 'That isn''t your team' using errcode = '42501';
    end if;
    if cardinality(p_gymnast_ids) > 500 then raise exception 'Your draft list is too long' using errcode = 'check_violation'; end if;
    perform 1 from public.league_members where id = p_member for no key update;
    delete from public.draft_list_entries where league_member_id = p_member;
    insert into public.draft_list_entries (league_member_id, gymnast_id, rank)
    select p_member, x.id, min(x.i) from unnest(p_gymnast_ids) with ordinality x(id, i) join public.gymnasts g on g.id = x.id group by x.id;
end $$;

-- Every minute: keeps drafts moving when nobody has the page open. Runs through teams on autopick in one go.
create or replace function public.process_live_drafts()
returns int language plpgsql security definer set search_path to 'public' as $$
declare
    r record;
    d public.live_drafts;
    v_picks int := 0;
begin
    for r in select league_id from public.live_drafts where phase = 'live' and auto_at < clock_timestamp() - interval '10 seconds' loop
        begin
            perform 1 from public.leagues where id = r.league_id for no key update;
            for i in 1 .. 100 loop
                select * into d from public.live_drafts where league_id = r.league_id;
                exit when d.phase <> 'live' or d.auto_at is null;
                -- First the turn that's overdue, then any teams on autopick after it.
                exit when d.auto_at > clock_timestamp()
                      and not coalesce((select autopick from public.live_draft_seats where league_member_id = public.live_draft_team(d, d.n)), false);
                perform public.live_draft_autopick(r.league_id);
                v_picks := v_picks + 1;
            end loop;
        exception when others then
            raise warning 'live draft failed for league %: %', r.league_id, sqlerrm;
        end;
    end loop;
    return v_picks;
end $$;

-- ---------- Keep everything else out of the way while a live draft isn't finished ----------

-- Rosters in a live draft league only change through the draft until it's finished.
create or replace function public.guard_live_draft_rosters()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
    v_league bigint := case when tg_op = 'DELETE' then old.league_id else new.league_id end;
begin
    if coalesce(current_setting('gymcord.live_draft', true), '') <> 'on'
       and exists (select 1 from public.leagues where id = v_league and draft_style = 'live' and autodraft_completed_at is null)
       and (tg_op = 'INSERT' or exists (select 1 from public.league_members where id = old.league_member_id)) then
        raise exception 'This league has a live draft. Rosters fill up during the draft.' using errcode = 'check_violation';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists roster_gymnasts_live_draft on public.roster_gymnasts;
create trigger roster_gymnasts_live_draft before insert or delete on public.roster_gymnasts
    for each row execute function public.guard_live_draft_rosters();

-- Players may reorder their roster rows, but not turn a row into a different gymnast.
create or replace function public.guard_roster_row_identity()
returns trigger language plpgsql set search_path to 'public' as $$
begin
    if auth.uid() is not null and coalesce(current_setting('gymcord.privileged', true), '') <> 'on'
       and (new.gymnast_id, new.league_id, new.league_member_id) is distinct from (old.gymnast_id, old.league_id, old.league_member_id) then
        raise exception 'You can only change the order of your roster' using errcode = '42501';
    end if;
    return new;
end $$;
drop trigger if exists roster_gymnasts_identity on public.roster_gymnasts;
create trigger roster_gymnasts_identity before update on public.roster_gymnasts
    for each row execute function public.guard_roster_row_identity();

-- Teams can't join or leave while their league is in the middle of a live draft.
create or replace function public.guard_live_draft_members()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
    if auth.uid() is not null and exists (
        select 1 from public.live_drafts d join public.leagues l on l.id = d.league_id
         where d.league_id = case when tg_op = 'DELETE' then old.league_id else new.league_id end and d.phase = 'live') then
        if tg_op = 'INSERT' then
            raise exception 'This league is drafting right now. Try again when the draft is finished.' using errcode = 'check_violation';
        end if;
        raise exception 'You can''t leave while the draft is running' using errcode = 'check_violation';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists league_members_live_draft on public.league_members;
create trigger league_members_live_draft before insert or delete on public.league_members
    for each row execute function public.guard_live_draft_members();

-- The number of rounds is set when the draft starts, so the roster size has to hold still until it's done.
create or replace function public.guard_live_draft_size()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
    if exists (select 1 from public.live_drafts where league_id = new.id and phase = 'live') then
        raise exception 'Roster size can''t change while the draft is running' using errcode = 'check_violation';
    end if;
    return new;
end $$;
drop trigger if exists leagues_live_draft_size on public.leagues;
create trigger leagues_live_draft_size before update of roster_size on public.leagues
    for each row when (new.roster_size is distinct from old.roster_size) execute function public.guard_live_draft_size();

-- Hosts can move a live draft's planned time in League settings, the same way as an autodraft's.
do $$
declare s text; t text;
begin
    s := pg_get_functiondef('public.update_league_settings'::regproc);
    t := replace(s, $a$if v_league.draft_style <> 'autodraft' then
            raise exception 'This league doesn''t use an autodraft'$a$, $b$if v_league.draft_style not in ('autodraft', 'live') then
            raise exception 'This league doesn''t draft on the site'$b$);
    t := replace(t, 'The autodraft has to run by noon Eastern on %', 'The draft has to be by noon Eastern on %');
    if t not like '%not in (''autodraft'', ''live'')%' or t not like '%The draft has to be by noon%' then
        raise exception 'update_league_settings has changed; update this migration';
    end if;
    execute t;
end $$;

-- ---------- Who can call what ----------
do $$
declare f regprocedure;
begin
    for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace
              and (proname like 'live\_draft\_%' or proname in ('process_live_drafts', 'save_draft_list', 'guard_live_draft_rosters',
                   'guard_live_draft_members', 'guard_live_draft_size', 'guard_roster_row_identity')) loop
        execute format('revoke all on function %s from public, anon, authenticated', f);
    end loop;
end $$;
grant execute on function
    public.live_draft_sync(bigint, int, int, boolean),
    public.live_draft_settings(bigint, bigint[], text, int),
    public.live_draft_start(bigint),
    public.live_draft_pick(bigint, int, bigint, int, int),
    public.live_draft_pause(bigint, boolean, int, int),
    public.live_draft_undo(bigint, int),
    public.live_draft_set_autopick(bigint, boolean, int, int),
    public.save_draft_list(bigint, bigint[])
to authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'gymcord-live-drafts';
select cron.schedule('gymcord-live-drafts', '* * * * *', $$select public.process_live_drafts()$$);
