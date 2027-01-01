-- Takes back 20270511_keep_who_you_spin.sql. Put the site and the bot back first. Spins that were made keep their trades, and teams can change them again.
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

select pg_temp.edit('public.early_request_problem(bigint, bigint[], bigint[])', $a$    if (l.draft_style$a$,
$b$    -- A gymnast wheel league spins for whoever joins, and that starts when Week 1 locks.
    if public.trade_wheel_of(p_league) is not null
       or (l.draft_style$b$);
select pg_temp.edit('public.partner_swap_problem(bigint, bigint, bigint, bigint)', $a$    select g.first_name || ' ' || g.last_name into v_name from public.gymnasts g
     where public.trade_wheel_of(a.league_id) is not null
       and (exists (select 1 from public.waiver_claims c where c.status = 'pending' and c.drop_gymnast_id = g.id and (c.league_member_id, g.id) in ((p_from, p_give), (p_to, p_get)))
            or exists (select 1 from public.trade_requests q where q.status = 'pending' and q.trade_spin_id is not null and g.id = any (q.drop_ids) and (q.league_member_id, g.id) in ((p_from, p_give), (p_to, p_get)))) limit 1;
    if v_name is not null then
        return v_name || ' can''t be swapped right now';
    end if;
    return coalesce(public.theme_problem(p_from,$a$,
$b$    return coalesce(public.theme_problem(p_from,$b$);
select pg_temp.edit('public.request_used_spin()', $a$    if v_spin.ended_at is null and v_spin.id = (public.trade_spin_now(new.league_member_id, 'gymnast')).id then$a$,
$b$    if v_spin.ended_at is null then$b$);
select pg_temp.edit('public.cancel_trade_request(bigint)', $a$    if r.trade_spin_id is not null and public.trade_wheel_of(r.league_id) is not null then
        raise exception 'You have to keep who you spin. Only your league host can say no now.' using errcode = 'check_violation';
    end if;
    update public.trade_requests set status = 'cancelled'$a$,
$b$    update public.trade_requests set status = 'cancelled'$b$);
select pg_temp.edit('public.trade_wheel_choices(bigint, bigint, text)', $a$                                                        and o.ended_at is null and o.used_at is null and (l.trade_mode = 'waiver' or o.until > public.app_now()))
                    and not exists (select 1 from public.trade_requests q where q.league_id = p_league and q.status = 'pending' and q.trade_spin_id is not null and g.id = any (q.add_ids)))),$a$,
$b$                                                        and o.ended_at is null and o.used_at is null and (l.trade_mode = 'waiver' or o.until > public.app_now())))),$b$);
select pg_temp.edit('public.trade_spin_json(public.trade_spins)', $a$case when l.trade_mode = 'waiver' and not s.early then$a$,
$b$case when l.trade_mode = 'waiver' then$b$);
select pg_temp.edit('public.trade_spin_json(public.trade_spins)', $a$'used', s.used_at is not null, 'state', public.trade_spin_state(s), 'drop', s.drop_gymnast_id, 'ask', s.ask, 'early', s.early,$a$,
$b$'used', s.used_at is not null,$b$);

drop trigger waiver_claims_kept on public.waiver_claims;
drop function public.guard_claim_kept(), public.trade_spin_hold(bigint, bigint, boolean, text), public.spin_for_trade(bigint, int, bigint, boolean, text), public.trade_spin_turn(bigint, boolean, int, bigint, boolean, text), public.trade_spin_state(public.trade_spins);
create or replace function public.trade_spin_now(p_member bigint, p_wheel text)
returns public.trade_spins language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select s.* from public.trade_spins s join public.leagues l on l.id = s.league_id
     where s.league_member_id = p_member and s.ended_at is null and (l.trade_mode = 'waiver' or s.until > public.app_now())
       and (s.used_at is not null or (s.gymnast_id is not null) = (p_wheel = 'gymnast'))
     order by s.used_at is null, s.id desc limit 1
$$;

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

create or replace function public.trade_spin_hold(p_member bigint)
returns jsonb language sql security definer set search_path to 'public', 'pg_temp' as $$ select public.trade_spin_turn(p_member, true, null) $$;

create or replace function public.spin_for_trade(p_member bigint, p_hold int default null)
returns jsonb language sql security definer set search_path to 'public', 'pg_temp' as $$ select public.trade_spin_turn(p_member, false, p_hold) $$;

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

alter table public.trade_spins drop column drop_gymnast_id, drop column ask, drop column early;
alter table public.trade_spin_holds drop column pressed_early;
revoke all on function public.trade_spin_turn(bigint, boolean, int), public.trade_spin_hold(bigint), public.spin_for_trade(bigint, int), public.trade_spin_problem(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.trade_spin_hold(bigint), public.spin_for_trade(bigint, int) to authenticated;
notify pgrst, 'reload schema';
commit;
