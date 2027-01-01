-- In a gymnast wheel league you keep who you spin. Teams say who they'd drop BEFORE they spin, and the spin itself makes the trade:
-- it goes on their trade list, or to the league host as a request. They can't take it back, change who goes or spin again.
--
--   * If she's gone before the trade goes through (the host moved her, or she left her school), the team can spin again.
--   * If the host says no, the team stays as it is until the next spin.
--   * One spin for each team until waivers run (or lineups lock, without the waiver wire), for the trade list and requests together.
--   * In leagues that take requests, an injured gymnast can be replaced with a spin as soon as the draft here is done. That spin ends when Week 1 locks.
--   * The league host can still move anyone by hand.
--
-- Goes after 20270510_waiver_order_choice.sql and before the site. Needs no spins yet, or none that still count. Undo: 20270511_keep_who_you_spin_UNDO.sql.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
    if exists (select 1 from public.trade_spins s join public.leagues l on l.id = s.league_id where s.ended_at is null and s.used_at is null and (l.trade_mode = 'waiver' or s.until > public.app_now())) then
        raise exception 'Someone has a spin from before this change. Nothing was changed.';
    end if;
end $$;

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.trade_spins
    add column drop_gymnast_id bigint references public.gymnasts (id),     -- who goes, picked before the spin. Null fills an open spot.
    add column ask boolean not null default false,                         -- it went to the league host instead of the trade list
    add column early boolean not null default false;                       -- for an injured gymnast, before Week 1 locked

alter table public.trade_spin_holds add column pressed_early boolean not null default false;   -- before Week 1 locked, so it ends with that lock

-- An early spin ends when Week 1 locks, also in a league with the waiver wire, so everyone starts the season with a spin.
create or replace function public.trade_spin_now(p_member bigint, p_wheel text)
returns public.trade_spins language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select s.* from public.trade_spins s join public.leagues l on l.id = s.league_id
     where s.league_member_id = p_member and s.ended_at is null and (l.trade_mode = 'waiver' and not s.early or s.until > public.app_now())
       and (s.used_at is not null or (s.gymnast_id is not null) = (p_wheel = 'gymnast'))
     order by s.used_at is null, s.id desc limit 1
$$;

-- 'waiting' for waivers or the host, 'used' when she joined, 'gone' when nobody can get her anymore (the team can spin again), 'no' when the host said no or it didn't work out.
create function public.trade_spin_state(s public.trade_spins)
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_asked text;
begin
    if s.used_at is not null then return 'used'; end if;
    if s.ask then
        select q.status into v_asked from public.trade_requests q where q.trade_spin_id = s.id order by q.id desc limit 1;
        if v_asked in ('declined', 'cancelled') then return 'no'; end if;
    end if;
    -- A player's other teams don't count here, or they could pick up whoever they spun in a league of their own to spin again.
    if not exists (select 1 from public.gymnasts g join public.leagues l on l.id = s.league_id
                    where g.id = s.gymnast_id and g.active and (l.pool_limit is null or g.id in (select p.id from public.pool_gymnasts(l.pool_limit) p))
                      and not exists (select 1 from public.roster_gymnasts r where r.league_id = s.league_id and r.gymnast_id = g.id)) then
        return 'gone';
    end if;
    if v_asked = 'pending' or exists (select 1 from public.waiver_claims c where c.league_member_id = s.league_member_id and c.status = 'pending' and c.add_gymnast_id = s.gymnast_id) then
        return 'waiting';
    end if;
    return 'no';
end $$;

select pg_temp.edit('public.trade_spin_json(public.trade_spins)', $a$'used', s.used_at is not null,$a$, $b$'used', s.used_at is not null, 'state', public.trade_spin_state(s), 'drop', s.drop_gymnast_id, 'ask', s.ask, 'early', s.early,$b$);
select pg_temp.edit('public.trade_spin_json(public.trade_spins)', $a$case when l.trade_mode = 'waiver' then$a$, $b$case when l.trade_mode = 'waiver' and not s.early then$b$);

-- Someone who waits for a host's answer is off everyone's wheel too, also after waivers ran.
select pg_temp.edit('public.trade_wheel_choices(bigint, bigint, text)', $a$                                                        and o.ended_at is null and o.used_at is null and (l.trade_mode = 'waiver' or o.until > public.app_now())))),$a$,
$b$                                                        and o.ended_at is null and o.used_at is null and (l.trade_mode = 'waiver' or o.until > public.app_now()))
                    and not exists (select 1 from public.trade_requests q where q.league_id = p_league and q.status = 'pending' and q.trade_spin_id is not null and g.id = any (q.add_ids)))),$b$);

drop function public.trade_spin_hold(bigint), public.spin_for_trade(bigint, int), public.trade_spin_turn(bigint, boolean, int);

-- Pressing the button and letting it go, the same as in a draft (20270423_hold_to_spin.sql). Pressing again keeps the same
-- order and the same luck, until waivers run (or lineups lock). p_drop is who goes, or 0 for an open spot.
create function public.trade_spin_turn(p_member bigint, p_press boolean, p_hold int, p_drop bigint, p_ask boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    s public.trade_spins;
    h public.trade_spin_holds;
    v_let record;
    v_league bigint;
    v_wheel text;
    v_choices bigint[];
    v_problem text;
    v_drops bigint[] := array_remove(array[nullif(p_drop, 0)], null);
    v_early boolean := not public.rosters_locked();
    v_until timestamptz := public.lineup_lock_at(public.current_season(), public.current_lineup_week(public.current_season()));
    v_was text := coalesce(current_setting('gymcord.privileged', true), '');
begin
    select league_id into v_league from public.league_members where id = p_member and user_id = auth.uid() and is_playing;
    if v_league is null then raise exception 'That isn''t your team' using errcode = '42501'; end if;
    -- One at a time in a league, and never during a waiver run.
    select * into l from public.leagues where id = v_league for update;
    v_wheel := public.trade_wheel_of(v_league);
    if v_wheel is null or l.trade_mode = 'none' then raise exception 'This league doesn''t spin for new gymnasts' using errcode = 'check_violation'; end if;
    s := public.trade_spin_now(p_member, v_wheel);
    if s.id is not null and public.trade_spin_state(s) <> 'gone' then
        return case when p_press then jsonb_build_object('spun', true) else public.trade_spin_json(s) end;
    end if;

    -- Everything that can be wrong with the trade is said before the wheel turns, because the spin makes it.
    if p_drop is null then raise exception 'Refresh the page, then pick who you''d drop before you spin' using errcode = 'check_violation'; end if;
    if coalesce(p_ask, false) then
        if not public.trade_requests_open(v_league) then raise exception 'This league uses waiver claims for every roster change' using errcode = 'check_violation'; end if;
        -- Whoever the wheel lands on comes in for the one who goes. Nobody is 0, so only the drop is checked.
        v_problem := case when v_early then public.early_request_problem(v_league, v_drops, array[0::bigint]) end;
        if v_problem is not null then raise exception '%', v_problem using errcode = 'check_violation'; end if;
        if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Tell your league host why you are asking' using errcode = 'check_violation'; end if;
        if length(p_reason) > 2000 then raise exception 'Use up to 2,000 characters to say why' using errcode = 'check_violation'; end if;
        if (select count(*) from public.trade_requests where league_member_id = p_member and status = 'pending' and trade_spin_id is distinct from s.id) >= 5 then
            raise exception 'You can have up to 5 open requests' using errcode = 'check_violation';
        end if;
    elsif v_early or l.trade_mode <> 'waiver' or public.app_now() < public.waivers_open_at(v_league) then
        raise exception 'You can''t spin until trades open' using errcode = 'check_violation';
    end if;
    if cardinality(v_drops) = 1 and not exists (select 1 from public.roster_gymnasts where league_member_id = p_member and gymnast_id = p_drop) then
        raise exception 'You can only drop a gymnast on your roster' using errcode = 'check_violation';
    elsif cardinality(v_drops) = 0 and (select count(*) from public.roster_gymnasts where league_member_id = p_member) >= l.roster_size then
        raise exception 'Your team is full, so pick who you''d drop first' using errcode = 'check_violation';
    elsif cardinality(v_drops) = 1 and exists (select 1 from public.trade_requests q where q.league_member_id = p_member and q.status = 'pending' and p_drop = any (q.drop_ids) and q.trade_spin_id is distinct from s.id) then
        raise exception 'Your league host still has to answer a request where she goes. Pick someone else to drop.' using errcode = 'check_violation';
    end if;

    v_choices := public.trade_wheel_choices(v_league, p_member, v_wheel);
    if cardinality(v_choices) = 0 then raise exception 'There''s nobody left on the wheel' using errcode = 'check_violation'; end if;
    delete from public.trade_spin_holds x where x.league_member_id = p_member and x.until <= public.app_now() and (l.trade_mode <> 'waiver' or x.pressed_early);
    if p_press then
        select * into h from public.trade_spin_holds x where x.league_member_id = p_member and x.wheel = v_wheel;
        if not found then
            h.ring := public.wheel_ring(v_choices);
            insert into public.trade_spin_holds (league_id, league_member_id, wheel, ring, choices, luck, until, pressed_early)
            values (v_league, p_member, v_wheel, h.ring, cardinality(v_choices), public.wheel_luck(cardinality(h.ring)), v_until, v_early)
            returning * into h;
        end if;
        return jsonb_build_object('spun', false, 'ring', to_jsonb(h.ring), 'ago', greatest(0, floor(extract(epoch from clock_timestamp() - h.pressed_at) * 1000)));
    end if;

    -- Once the wheel has picked, nothing may say who. An error would put the press back, so someone could see who each hold gives and then choose.
    begin
    -- The one from before is gone, and so is the trade it made.
    if s.id is not null then
        update public.trade_spins set ended_at = now() where id = s.id;
        perform set_config('gymcord.privileged', 'on', true);
        update public.waiver_claims set status = 'invalid', result_note = 'She left the draft pool, so you could spin again' where league_member_id = p_member and status = 'pending' and add_gymnast_id = s.gymnast_id;
        perform set_config('gymcord.privileged', v_was, true);
        update public.trade_requests set status = 'failed', result_note = 'She left the draft pool, so the team could spin again', updated_at = now() where trade_spin_id = s.id and status = 'pending';
    end if;

    -- wheel_let_go() works out where it stops, from live_draft_holds. So the press goes there for a moment, under the team's id below zero, which is never a pick.
    delete from public.trade_spin_holds x where x.league_member_id = p_member and x.wheel = v_wheel returning * into h;
    if found then
        insert into public.live_draft_holds (league_id, n, theme, ring, choices, luck, pressed_at) values (v_league, -p_member, false, h.ring, h.choices, h.luck, h.pressed_at);
    end if;
    select * into v_let from public.wheel_let_go(v_league, (-p_member)::int, false, v_choices, p_hold);
    insert into public.trade_spins (league_id, league_member_id, ncaa_team_id, gymnast_id, ring, choices, hold, luck, until, drop_gymnast_id, ask, early)
    values (v_league, p_member, (select ncaa_team_id from public.gymnasts where id = v_let.won), v_let.won, v_let.ring, v_let.choices, v_let.hold, v_let.luck, v_until, v_drops[1], coalesce(p_ask, false), v_early)
    returning * into s;
    -- The guards below only let this trade through.
    perform set_config('gymcord.spin_trade', s.id::text, true);
    if s.ask then
        perform public.request_trade(v_league, v_drops, array[s.gymnast_id], p_reason);
    else
        insert into public.waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values (v_league, p_member, s.gymnast_id, s.drop_gymnast_id, 1, 'pending');
    end if;
    perform set_config('gymcord.spin_trade', '', true);
    exception when others then
        raise exception 'That didn''t work, and nothing was changed. Refresh the page and try again.' using errcode = 'check_violation';
    end;
    return public.trade_spin_json(s);
end $$;

-- Pressing: what goes by and in which order. It never says there's luck waiting. 'spun' is true when this team has its spin already.
create function public.trade_spin_hold(p_member bigint, p_drop bigint default null, p_ask boolean default false, p_reason text default null)
returns jsonb language sql security definer set search_path to 'public', 'pg_temp' as $$ select public.trade_spin_turn(p_member, true, null, p_drop, p_ask, p_reason) $$;

-- Letting go after p_hold ms, which makes the trade. A second time gets the same spin.
create function public.spin_for_trade(p_member bigint, p_hold int default null, p_drop bigint default null, p_ask boolean default false, p_reason text default null)
returns jsonb language sql security definer set search_path to 'public', 'pg_temp' as $$ select public.trade_spin_turn(p_member, false, p_hold, p_drop, p_ask, p_reason) $$;

revoke all on function public.trade_spin_state(public.trade_spins), public.trade_spin_turn(bigint, boolean, int, bigint, boolean, text), public.trade_spin_hold(bigint, bigint, boolean, text),
    public.spin_for_trade(bigint, int, bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.trade_spin_hold(bigint, bigint, boolean, text), public.spin_for_trade(bigint, int, bigint, boolean, text) to authenticated;

-- ---------- Nobody can add, change or take back a trade by hand ----------

create or replace function public.guard_claim_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if coalesce(current_setting('gymcord.privileged', true), '') = 'on' then return new; end if;
    -- Before Week 1 locks a list can only be for the injury draft (20270403), which doesn't spin.
    if public.trade_wheel_of(new.league_id) is null or not public.rosters_locked() then return new; end if;
    if tg_op = 'INSERT' then
        if coalesce(current_setting('gymcord.spin_trade', true), '') = '' then raise exception 'In this league, you spin the wheel to add a gymnast' using errcode = 'check_violation'; end if;
    elsif (new.league_id, new.league_member_id, new.add_gymnast_id, new.add_alias_id, new.drop_gymnast_id, new.status) is distinct from (old.league_id, old.league_member_id, old.add_gymnast_id, old.add_alias_id, old.drop_gymnast_id, old.status) then
        raise exception 'You have to keep who you spin, so this trade can''t change' using errcode = 'check_violation';
    end if;
    return new;
end $$;

create function public.guard_claim_kept()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if old.status = 'pending' and auth.uid() is not null and coalesce(current_setting('gymcord.privileged', true), '') <> 'on' and public.trade_wheel_of(old.league_id) is not null and public.rosters_locked()
       -- The whole team may be going.
       and exists (select 1 from public.league_members where id = old.league_member_id) then
        raise exception 'You have to keep who you spin, so this trade can''t be removed' using errcode = 'check_violation';
    end if;
    return old;
end $$;
revoke all on function public.guard_claim_kept() from public, anon, authenticated;
create trigger waiver_claims_kept before delete on public.waiver_claims for each row execute function public.guard_claim_kept();

create or replace function public.guard_request_spin()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    new.trade_spin_id := null;
    if public.trade_wheel_of(new.league_id) is null then return new; end if;
    new.trade_spin_id := nullif(current_setting('gymcord.spin_trade', true), '')::bigint;
    if new.trade_spin_id is null then raise exception 'In this league, you spin the wheel to add a gymnast' using errcode = 'check_violation'; end if;
    return new;
end $$;
drop function public.trade_spin_problem(bigint, bigint, bigint);

select pg_temp.edit('public.cancel_trade_request(bigint)', $a$    update public.trade_requests set status = 'cancelled'$a$, $b$    if r.trade_spin_id is not null and public.trade_wheel_of(r.league_id) is not null then
        raise exception 'You have to keep who you spin. Only your league host can say no now.' using errcode = 'check_violation';
    end if;
    update public.trade_requests set status = 'cancelled'$b$);

-- A host's yes to an older spin leaves the newer one and its trade alone.
select pg_temp.edit('public.request_used_spin()', $a$    if v_spin.ended_at is null then$a$, $b$    if v_spin.ended_at is null and v_spin.id = (public.trade_spin_now(new.league_member_id, 'gymnast')).id then$b$);

-- Swapping away who you said you'd drop would get you out of the trade. It doesn't say why, because your partner can't see your spin.
select pg_temp.edit('public.partner_swap_problem(bigint, bigint, bigint, bigint)', $a$    return coalesce(public.theme_problem(p_from,$a$, $b$    select g.first_name || ' ' || g.last_name into v_name from public.gymnasts g
     where public.trade_wheel_of(a.league_id) is not null
       and (exists (select 1 from public.waiver_claims c where c.status = 'pending' and c.drop_gymnast_id = g.id and (c.league_member_id, g.id) in ((p_from, p_give), (p_to, p_get)))
            or exists (select 1 from public.trade_requests q where q.status = 'pending' and q.trade_spin_id is not null and g.id = any (q.drop_ids) and (q.league_member_id, g.id) in ((p_from, p_give), (p_to, p_get)))) limit 1;
    if v_name is not null then
        return v_name || ' can''t be swapped right now';
    end if;
    return coalesce(public.theme_problem(p_from,$b$);

-- ---------- Injured gymnasts before Week 1 ----------
select pg_temp.edit('public.early_request_problem(bigint, bigint[], bigint[])', $a$    -- A gymnast wheel league spins for whoever joins, and that starts when Week 1 locks.
    if public.trade_wheel_of(p_league) is not null
       or (l.draft_style$a$, $b$    if (l.draft_style$b$);
notify pgrst, 'reload schema';
commit;
