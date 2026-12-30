-- Wheelie trades: in a league with a wheel, new gymnasts come from a spin during the season too.
--   leagues.trade_wheel     the host's choice in a league that drafted somewhere else: 'school', 'gymnast' or null
--   leagues.draft_wheel     a league that drafted on the site with a wheel keeps spinning, with nothing to set
--
--   * One spin for each team until waivers run (or until lineups lock, in a league without the waiver wire).
--     It's held and drawn like in a draft, and saved here: refreshing, backing out or switching the wheel can't get another one.
--     A host who moves the waiver day or turns the waiver wire off and on can start a new round of spins, for every team.
--   * One spin is one gymnast. A school's trade list can hold several people, and the first that goes through ends it.
--   * It covers waivers, trade requests and late adds. The league host can still move anyone by hand.
--
-- Goes after 20270421_alias_mode.sql and 20270423_hold_to_spin.sql. Nothing changes for leagues without a wheel. Undo: 20270425_trade_wheel_UNDO.sql.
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

alter table public.leagues
    add column if not exists trade_wheel text,
    add constraint leagues_trade_wheel_check check (trade_wheel is null or (trade_wheel in ('school', 'gymnast') and draft_style = 'previously_drafted'));
grant select (trade_wheel) on public.leagues to anon, authenticated;   -- changing it goes through update_league_settings()

create table public.trade_spins (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    ncaa_team_id bigint not null references public.ncaa_teams (id),
    gymnast_id bigint references public.gymnasts (id),      -- only on a gymnast wheel
    options bigint[] not null default '{}',                 -- the schools on the wheel, in the order they went by
    choices int not null,
    ring bigint[],                                          -- a gymnast wheel's order; a school wheel's is in options
    hold int,                                               -- how long the button was held (ms)
    luck int,                                               -- how many places it moved after that
    spun_at timestamptz not null default clock_timestamp(),
    until timestamptz not null,                             -- the next lineup lock, when it ends in a league without the waiver wire
    used_at timestamptz,                                    -- it got someone
    ended_at timestamptz                                    -- waivers ran
);
-- What someone spun is private until the trade goes through, like a trade list. Only the functions below read and write it.
alter table public.trade_spins enable row level security;
revoke all on public.trade_spins from public, anon, authenticated;
create index trade_spins_member on public.trade_spins (league_member_id, until desc);
create index trade_spins_league on public.trade_spins (league_id) where ended_at is null;
create trigger site_closed_guard after insert on public.trade_spins for each statement execute function public.site_closed_guard();
create trigger ab_removed_team before insert on public.trade_spins for each row execute function public.guard_removed_team();
create trigger members_only_guard before insert on public.trade_spins for each statement execute function public.members_only_guard();
create trigger test_date_write_guard before insert on public.trade_spins for each row execute function public.test_date_write_guard();

-- A press that hasn't been let go yet, the same as live_draft_holds. It lasts as long as a spin would, so nobody can wait for a better wheel.
create table public.trade_spin_holds (
    league_id bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    wheel text not null,                                    -- a school wheel and a gymnast wheel each keep their own
    ring bigint[] not null,
    choices int not null,
    luck int not null,                                      -- a secret until it's let go
    pressed_at timestamptz not null default clock_timestamp(),
    until timestamptz not null,
    primary key (league_member_id, wheel)
);
alter table public.trade_spin_holds enable row level security;
revoke all on public.trade_spin_holds from public, anon, authenticated;
create index trade_spin_holds_league on public.trade_spin_holds (league_id);
create trigger site_closed_guard after insert on public.trade_spin_holds for each statement execute function public.site_closed_guard();
create trigger ab_removed_team before insert on public.trade_spin_holds for each row execute function public.guard_removed_team();
create trigger members_only_guard before insert on public.trade_spin_holds for each statement execute function public.members_only_guard();
create trigger test_date_write_guard before insert on public.trade_spin_holds for each row execute function public.test_date_write_guard();

alter table public.trade_requests add column if not exists trade_spin_id bigint references public.trade_spins (id) on delete set null;
create index trade_requests_spin_id on public.trade_requests (trade_spin_id) where trade_spin_id is not null;

create or replace function public.trade_wheel_of(p_league bigint)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    -- In an alias league players pick aliases, and a spin would say who one is.
    -- With theme rounds a replacement has to fit the theme of her round. A spin on top of that could land on nobody who does.
    select case when l.alias_mode is not null or l.round_themes is not null then null
                when l.draft_style = 'previously_drafted' then l.trade_wheel else l.draft_wheel end
      from public.leagues l where l.id = p_league
$$;

-- A team's spin that still counts. With the waiver wire it lasts until waivers have really run, also when they run late
-- or the host moves the day.
create or replace function public.trade_spin_now(p_member bigint, p_wheel text)
returns public.trade_spins language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select s.* from public.trade_spins s join public.leagues l on l.id = s.league_id
     where s.league_member_id = p_member and s.ended_at is null and (l.trade_mode = 'waiver' or s.until > public.app_now())
       and (s.used_at is not null or (s.gymnast_id is not null) = (p_wheel = 'gymnast'))
     order by s.used_at is null, s.id desc limit 1
$$;

create or replace function public.trade_spin_json(s public.trade_spins)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when s.id is null then null else
        jsonb_build_object('id', s.id, 'team', s.league_member_id, 'school', s.ncaa_team_id, 'gymnast', s.gymnast_id, 'options', to_jsonb(s.options), 'choices', s.choices,
                           'used', s.used_at is not null, 'hold', s.hold, 'luck', s.luck,
                           -- Who went by, while the wheel can still be turning.
                           'ring', case when s.spun_at > clock_timestamp() - interval '30 seconds' then to_jsonb(s.ring) end,
                           'until', (select case when l.trade_mode = 'waiver' then public.waiver_slot(l.waiver_process_day, greatest(public.app_now(), public.waivers_open_at(l.id)), true) else s.until end
                                       from public.leagues l where l.id = s.league_id),
                            'ago', greatest(0, floor(extract(epoch from clock_timestamp() - s.spun_at) * 1000))) end
$$;

create or replace function public.my_trade_spin(p_member bigint)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select public.trade_spin_json(public.trade_spin_now(m.id, public.trade_wheel_of(m.league_id)))
      from public.league_members m where m.id = p_member and m.user_id = auth.uid()
$$;

-- What this team's wheel can land on now: schools or gymnasts.
create or replace function public.trade_wheel_choices(p_league bigint, p_member bigint, p_wheel text)
returns bigint[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    -- Nobody chose who a gymnast wheel leaves out in a league that drafted off the site, so it's like a new one here: no injured gymnasts and nobody who sat out.
    with w as materialized (
            select g.id, g.school, g.out_long or (p_wheel = 'gymnast' and l.draft_wheel is null and public.wheel_sits_out(x)) as out_long
              from public.leagues l, public.wheel_gymnasts(p_league, p_member) g join public.gymnasts x on x.id = g.id
             where l.id = p_league
             -- Someone this team replaced in the injury draft can't come back this season.
               and g.id not in (select x.gymnast_id from public.injury_draft_gymnasts x join public.injury_drafts d on d.id = x.injury_draft_id
                                 where x.league_member_id = p_member and x.swapped_at is not null and d.season_year = public.current_season())
             -- Someone another team just spun is off a gymnast wheel, so two teams don't wait for the same person.
               and (p_wheel = 'school' or not exists (select 1 from public.trade_spins o where o.league_id = p_league and o.gymnast_id = g.id
                                                        and o.ended_at is null and o.used_at is null and (l.trade_mode = 'waiver' or o.until > public.app_now())))),
         c as (select distinct case when p_wheel = 'school' then w.school else w.id end as id from w where not w.out_long or not exists (select 1 from w y where not y.out_long))
    select coalesce(array_agg(c.id), '{}') from c where c.id is not null
$$;

-- Pressing the button and letting it go, the same as in a draft (20270423_hold_to_spin.sql). Pressing again keeps the same
-- order and the same luck, until waivers run (or lineups lock).
create or replace function public.trade_spin_turn(p_member bigint, p_press boolean, p_hold int)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    s public.trade_spins;
    h public.trade_spin_holds;
    v_let record;
    v_league bigint;
    v_wheel text;
    v_choices bigint[];
    v_until timestamptz := public.lineup_lock_at(public.current_season(), public.current_lineup_week(public.current_season()));
begin
    select league_id into v_league from public.league_members where id = p_member and user_id = auth.uid() and is_playing;
    if v_league is null then raise exception 'That isn''t your team' using errcode = '42501'; end if;
    -- One at a time in a league, and never during a waiver run.
    select * into l from public.leagues where id = v_league for update;
    v_wheel := public.trade_wheel_of(v_league);
    if v_wheel is null or l.trade_mode = 'none' then raise exception 'This league doesn''t spin for new gymnasts' using errcode = 'check_violation'; end if;
    if not public.rosters_locked() or (l.trade_mode = 'waiver' and not public.trade_requests_open(v_league) and public.app_now() < public.waivers_open_at(v_league)) then
        raise exception 'You can''t spin until trades open' using errcode = 'check_violation';
    end if;
    s := public.trade_spin_now(p_member, v_wheel);
    if s.id is not null then
        -- It stays, unless this league has nobody left to get with it. A player's other teams don't count here, or they could
        -- pick up whoever they spun in a league of their own to spin again.
        if s.used_at is not null or exists (select 1 from public.gymnasts g
                                             where g.active and case when s.gymnast_id is null then g.ncaa_team_id = s.ncaa_team_id else g.id = s.gymnast_id end
                                               and not exists (select 1 from public.roster_gymnasts r where r.league_id = v_league and r.gymnast_id = g.id)
                                               and (l.pool_limit is null or g.id in (select p.id from public.pool_gymnasts(l.pool_limit) p))) then
            return case when p_press then jsonb_build_object('spun', true) else public.trade_spin_json(s) end;
        end if;
        update public.trade_spins set ended_at = now() where id = s.id;
    end if;

    v_choices := public.trade_wheel_choices(v_league, p_member, v_wheel);
    if cardinality(v_choices) = 0 then raise exception 'There''s nobody left on the wheel' using errcode = 'check_violation'; end if;
    if l.trade_mode <> 'waiver' then delete from public.trade_spin_holds x where x.league_member_id = p_member and x.until <= public.app_now(); end if;
    if p_press then
        select * into h from public.trade_spin_holds x where x.league_member_id = p_member and x.wheel = v_wheel;
        if not found then
            h.ring := public.wheel_ring(v_choices);
            insert into public.trade_spin_holds (league_id, league_member_id, wheel, ring, choices, luck, until)
            values (v_league, p_member, v_wheel, h.ring, cardinality(v_choices), public.wheel_luck(cardinality(h.ring)), v_until)
            returning * into h;
        end if;
        return jsonb_build_object('spun', false, 'ring', to_jsonb(h.ring), 'ago', greatest(0, floor(extract(epoch from clock_timestamp() - h.pressed_at) * 1000)));
    end if;

    -- wheel_let_go() works out where it stops, from live_draft_holds. So the press goes there for a moment, under the team's id below zero, which is never a pick.
    delete from public.trade_spin_holds x where x.league_member_id = p_member and x.wheel = v_wheel returning * into h;
    if found then
        insert into public.live_draft_holds (league_id, n, theme, ring, choices, luck, pressed_at) values (v_league, -p_member, false, h.ring, h.choices, h.luck, h.pressed_at);
    end if;
    select * into v_let from public.wheel_let_go(v_league, (-p_member)::int, false, v_choices, p_hold);
    insert into public.trade_spins (league_id, league_member_id, ncaa_team_id, gymnast_id, options, ring, choices, hold, luck, until)
    values (v_league, p_member, case when v_wheel = 'school' then v_let.won else (select ncaa_team_id from public.gymnasts where id = v_let.won) end,
            case when v_wheel = 'gymnast' then v_let.won end,
            case when v_wheel = 'school' then v_let.ring else '{}' end, case when v_wheel = 'gymnast' then v_let.ring end,
            v_let.choices, v_let.hold, v_let.luck, v_until)
    returning * into s;
    return public.trade_spin_json(s);
end $$;

-- Pressing: what goes by and in which order. It never says there's luck waiting. 'spun' is true when this team has its spin already.
create or replace function public.trade_spin_hold(p_member bigint)
returns jsonb language sql security definer set search_path to 'public', 'pg_temp' as $$ select public.trade_spin_turn(p_member, true, null) $$;

-- Letting go after p_hold ms. A second time gets the same spin.
create or replace function public.spin_for_trade(p_member bigint, p_hold int default null)
returns jsonb language sql security definer set search_path to 'public', 'pg_temp' as $$ select public.trade_spin_turn(p_member, false, p_hold) $$;

-- What's wrong with adding someone, or null.
create or replace function public.trade_spin_problem(p_league bigint, p_member bigint, p_gymnast bigint)
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_wheel text := public.trade_wheel_of(p_league);
    s public.trade_spins;
begin
    if v_wheel is null then return null; end if;
    s := public.trade_spin_now(p_member, v_wheel);
    if s.id is null then return 'Spin the wheel first'; end if;
    if s.used_at is not null then return 'You already got a gymnast with this spin'; end if;
    if s.gymnast_id is not null and s.gymnast_id <> p_gymnast then
        return 'The wheel landed on ' || (select first_name || ' ' || last_name from public.gymnasts where id = s.gymnast_id) || ', so you can only add her';
    end if;
    if not exists (select 1 from public.gymnasts where id = p_gymnast and ncaa_team_id = s.ncaa_team_id) then
        return 'The wheel landed on ' || (select short_name from public.ncaa_teams where id = s.ncaa_team_id) || '. Pick someone from there.';
    end if;
    return null;
end $$;

-- ---------- Waivers ----------

-- A new trade waits for a spin, a waiver run or a change of settings that's going on, before anything checks it.
-- Otherwise it's checked against the old rules. A change can't wait: the run may be waiting for that row.
-- The name puts it first.
create or replace function public.wait_for_league()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    perform 1 from public.leagues where id = new.league_id for key share;
    return new;
end $$;
create trigger aa_wait_for_league before insert on public.waiver_claims for each row execute function public.wait_for_league();
create trigger aa_wait_for_league before insert on public.trade_requests for each row execute function public.wait_for_league();
-- One that still doesn't fit is marked, so it can't stop everyone's waivers.
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                if public.swapped_out(v_member, c.add_gymnast_id) then
$a$,
$b$                if c.add_alias_id is null and exists (select 1 from public.leagues where id = p_league and alias_mode is not null)
                   and not exists (select 1 from public.league_aliases a where a.league_id = p_league and a.gymnast_id = c.add_gymnast_id and a.known_at is not null) then
                    update public.waiver_claims set status = 'invalid', result_note = 'This league uses aliases for new gymnasts', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if public.swapped_out(v_member, c.add_gymnast_id) then
$b$);

create or replace function public.guard_claim_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_problem text;
begin
    if new.status <> 'pending' or coalesce(current_setting('gymcord.privileged', true), '') = 'on' then return new; end if;
    -- Before Week 1 locks a list can only be for the injury draft (20270403), which doesn't spin.
    if public.trade_wheel_of(new.league_id) is null or not public.rosters_locked() then return new; end if;
    v_problem := public.trade_spin_problem(new.league_id, new.league_member_id, new.add_gymnast_id);
    if v_problem is not null then raise exception '%', v_problem using errcode = 'check_violation'; end if;
    return new;
end $$;
-- The name puts it after waiver_claims_validate, which checks whose team it is. Before that, the message would tell anyone what a team spun.
create trigger waiver_claims_validate_spin before insert or update on public.waiver_claims for each row execute function public.guard_claim_spin();

-- One spin is one gymnast, however she came.
create or replace function public.use_trade_spin(p_league bigint, p_member bigint, p_spin bigint, p_run bigint)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_was text := coalesce(current_setting('gymcord.privileged', true), '');
begin
    update public.trade_spins set used_at = clock_timestamp() where id = p_spin and used_at is null;
    perform set_config('gymcord.privileged', 'on', true);
    update public.waiver_claims set status = 'invalid', result_note = 'You already got a gymnast with this spin', run_id = p_run
     where league_member_id = p_member and status = 'pending';
    perform set_config('gymcord.privileged', v_was, true);
    update public.trade_requests set status = 'failed', result_note = 'You already got a gymnast with this spin', updated_at = now()
     where league_member_id = p_member and status = 'pending' and trade_spin_id = p_spin;
end $$;

create or replace function public.claim_won_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_wheel text := public.trade_wheel_of(new.league_id);
begin
    if v_wheel is not null and public.rosters_locked() then
        perform public.use_trade_spin(new.league_id, new.league_member_id, (public.trade_spin_now(new.league_member_id, v_wheel)).id, new.run_id);
    end if;
    return null;
end $$;
create trigger waiver_claims_won_spin after update of status on public.waiver_claims
    for each row when (new.status = 'won' and old.status = 'pending') execute function public.claim_won_spin();

-- When waivers have run on their own day, everyone can spin again. A host who runs them early doesn't get more spins.
create or replace function public.end_trade_spins()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    update public.trade_spins set ended_at = now() where league_id = new.league_id and ended_at is null;
    delete from public.trade_spin_holds where league_id = new.league_id;
    return null;
end $$;
create trigger waiver_runs_end_spins after update of finished_at on public.waiver_runs
    for each row when (old.finished_at is null and new.finished_at is not null and new.scheduled_for is not null) execute function public.end_trade_spins();

-- ---------- Trade requests ----------

create or replace function public.guard_request_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_wheel text := public.trade_wheel_of(new.league_id);
    v_problem text;
begin
    new.trade_spin_id := null;
    if v_wheel is null then return new; end if;
    if cardinality(new.add_ids) > 1 then raise exception 'You can add one gymnast for each spin' using errcode = 'check_violation'; end if;
    v_problem := public.trade_spin_problem(new.league_id, new.league_member_id, new.add_ids[1]);
    if v_problem is not null then raise exception '%', v_problem using errcode = 'check_violation'; end if;
    new.trade_spin_id := (public.trade_spin_now(new.league_member_id, v_wheel)).id;
    return new;
end $$;
create trigger trade_requests_spin before insert on public.trade_requests for each row execute function public.guard_request_spin();

create or replace function public.request_used_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_spin public.trade_spins;
begin
    select * into v_spin from public.trade_spins where id = new.trade_spin_id;
    if v_spin.used_at is not null and public.trade_wheel_of(new.league_id) is not null then raise exception 'That team already got a gymnast with this spin' using errcode = 'check_violation'; end if;
    -- Without a wheel now, she came from the spin but nothing else depends on it.
    if public.trade_wheel_of(new.league_id) is null then
        update public.trade_spins set used_at = clock_timestamp() where id = new.trade_spin_id and used_at is null;
        return null;
    end if;
    -- A request can wait until after waivers ran. Then the trade list belongs to a newer spin and stays.
    if v_spin.ended_at is null then
        perform public.use_trade_spin(new.league_id, new.league_member_id, new.trade_spin_id, null);
    else
        update public.trade_spins set used_at = clock_timestamp() where id = new.trade_spin_id;
        update public.trade_requests set status = 'failed', result_note = 'You already got a gymnast with this spin', updated_at = now()
         where league_member_id = new.league_member_id and status = 'pending' and trade_spin_id = new.trade_spin_id;
    end if;
    return null;
end $$;
create trigger trade_requests_used_spin after update of status on public.trade_requests
    for each row when (new.status = 'approved' and old.status = 'pending' and new.trade_spin_id is not null) execute function public.request_used_spin();

-- A waiver run closes requests too, so approving one takes the league first, in the same order as the run.
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', $a$    select * into r from public.trade_requests where id = p_id for update;$a$,
$b$    perform 1 from public.leagues l where l.id = (select league_id from public.trade_requests where id = p_id) and public.is_commissioner(l.id) for update;
    select * into r from public.trade_requests where id = p_id for update;$b$);

-- ---------- Late adds ----------

-- Filling an open spot from the draft pool would skip the wheel. Teams can ask the host with a spin instead.
create or replace function public.guard_late_add_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if auth.uid() is not null and coalesce(current_setting('gymcord.privileged', true), '') <> 'on' and public.rosters_locked()
       and public.trade_wheel_of(new.league_id) is not null
       -- Saving a new roster order also comes through here as an insert.
       and not exists (select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = new.gymnast_id) then
        raise exception 'This league spins for new gymnasts. Go to Trades to spin.' using errcode = 'check_violation';
    end if;
    return new;
end $$;
create trigger roster_gymnasts_late_spin before insert on public.roster_gymnasts for each row execute function public.guard_late_add_spin();

-- ---------- The setting ----------

select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$        trade_mode = coalesce(p_patch->>'trade_mode', trade_mode),$a$,
$b$        trade_wheel = case when p_patch ? 'trade_wheel' then nullif(p_patch->>'trade_wheel', '') else trade_wheel end,
        trade_mode = coalesce(p_patch->>'trade_mode', trade_mode),$b$);

-- Trades that were sent in before the wheel don't fit it.
create or replace function public.start_trade_wheel()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_was text := coalesce(current_setting('gymcord.privileged', true), '');
begin
    perform set_config('gymcord.privileged', 'on', true);
    update public.waiver_claims set status = 'cancelled', result_note = 'The league host changed how teams add a gymnast' where league_id = new.id and status = 'pending';
    perform set_config('gymcord.privileged', v_was, true);
    update public.trade_requests set status = 'cancelled', result_note = 'The league host changed how teams add a gymnast', updated_at = now() where league_id = new.id and status = 'pending';
    return null;
end $$;
create trigger leagues_start_trade_wheel after update of trade_wheel on public.leagues
    for each row when (new.trade_wheel is not null and new.trade_wheel is distinct from old.trade_wheel) execute function public.start_trade_wheel();

-- Aliases or a wheel, never both: a spun gymnast would have a name, and a spun school would be a clue.
-- Runs after leagues_alias_mode, which knows who's on a team by then.
create or replace function public.guard_trade_wheel_aliases()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if tg_op = 'UPDATE' and old.alias_mode is not null then
        raise exception 'A league with aliases can''t use the wheel. Turn aliases off first.' using errcode = 'check_violation';
    end if;
    new.trade_wheel := null;
    return new;
end $$;
create trigger leagues_trade_wheel_aliases before insert or update of alias_mode, trade_wheel on public.leagues
    for each row when (new.alias_mode is not null and new.trade_wheel is not null) execute function public.guard_trade_wheel_aliases();
alter table public.leagues add constraint leagues_trade_wheel_or_aliases check (trade_wheel is null or alias_mode is null);

-- Requests by name can't go through once there are aliases. Waiver wire trades are ended by guard_alias_mode().
create or replace function public.start_trade_aliases()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    update public.trade_requests r set status = 'cancelled', result_note = 'The league host changed how teams add a gymnast', updated_at = now()
     where r.league_id = new.id and r.status = 'pending'
       and exists (select 1 from unnest(r.add_ids) x where not exists (select 1 from public.league_aliases a where a.league_id = new.id and a.gymnast_id = x and a.known_at is not null));
    return null;
end $$;
create trigger leagues_start_trade_aliases after update of alias_mode on public.leagues
    for each row when (new.alias_mode is not null and old.alias_mode is null) execute function public.start_trade_aliases();

select pg_temp.edit('public.log_league_rules()', $a$'trade_mode', 'waiver_process_day'$a$, $b$'trade_mode', 'trade_wheel', 'waiver_process_day'$b$);

revoke all on function public.trade_wheel_of(bigint), public.trade_spin_now(bigint, text), public.trade_spin_json(public.trade_spins), public.my_trade_spin(bigint), public.trade_wheel_choices(bigint, bigint, text), public.trade_spin_turn(bigint, boolean, int), public.trade_spin_hold(bigint), public.spin_for_trade(bigint, int),
    public.trade_spin_problem(bigint, bigint, bigint), public.wait_for_league(), public.guard_claim_spin(), public.use_trade_spin(bigint, bigint, bigint, bigint), public.claim_won_spin(), public.end_trade_spins(),
    public.guard_request_spin(), public.request_used_spin(), public.guard_late_add_spin(), public.start_trade_wheel(), public.guard_trade_wheel_aliases(), public.start_trade_aliases() from public, anon, authenticated;
grant execute on function public.my_trade_spin(bigint), public.trade_spin_hold(bigint), public.spin_for_trade(bigint, int) to authenticated;

-- ---------- League copies ----------

-- Before trade_requests, which point at them.
select pg_temp.edit('league_backups.tables()', $a$(11, 'trade_requests', 'league_id = $1')$a$, $b$(10, 'trade_spins', 'league_id = $1'),
           (28, 'trade_spin_holds', 'league_id = $1'),
           (11, 'trade_requests', 'league_id = $1')$b$);
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', $a$'waiver_claims', 'trade_requests',$a$, $b$'waiver_claims', 'trade_spins', 'trade_spin_holds', 'trade_requests',$b$);
notify pgrst, 'reload schema';
commit;
