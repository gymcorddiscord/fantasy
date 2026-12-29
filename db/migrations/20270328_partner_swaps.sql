-- Duel: partners can swap one gymnast for another, once a week, unless the league host turns it off.
--   * leagues.partner_swaps: on by default, for leagues that already exist too, and only means something in a Duel league that has trades.
--   * ask_partner_swap(), answer_partner_swap(), cancel_partner_swap(): the only ways to write partner_swaps.
--   * Asks open when Week 1 locks. One that isn't answered ends when the next week locks.
--   * A gymnast who joined either team since the last lock has to wait for the next one, so a pair can't pass a waiver win along.
-- Every other rule about moving gymnasts between teams stays: partners are the one exception.
begin;
set local lock_timeout = '3s';
-- Slow drafts run for days and don't count. The column is read this way because main's test copy doesn't have it yet.
do $$ begin
    if exists (select 1 from public.live_drafts d where phase = 'live' and paused_ms is null and to_jsonb(d) ->> 'slow' is distinct from 'true') then
        raise exception 'A live draft is running. Nothing was changed.';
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

alter table public.leagues add column partner_swaps boolean default true;   -- Null means on, so league copies from before this still restore.
grant select (partner_swaps) on public.leagues to anon, authenticated;

create table public.partner_swaps (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    from_member_id bigint not null references public.league_members (id) on delete cascade,
    to_member_id bigint not null references public.league_members (id) on delete cascade,
    give_id bigint not null references public.gymnasts (id) on delete cascade,   -- leaves the team that asked
    get_id bigint not null references public.gymnasts (id) on delete cascade,    -- joins it
    season_year int not null,
    week_number int not null,                                  -- the week it would count from
    status text not null default 'pending' check (status in ('pending', 'done', 'declined', 'cancelled', 'failed')),
    result_note text,
    transaction_id bigint references public.league_transactions (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (from_member_id <> to_member_id and give_id <> get_id)
);
create index partner_swaps_from on public.partner_swaps (from_member_id, season_year, week_number);
create index partner_swaps_to on public.partner_swaps (to_member_id, season_year, week_number);
create index partner_swaps_league on public.partner_swaps (league_id);

alter table public.partner_swaps enable row level security;
revoke all on public.partner_swaps from public, anon, authenticated;
grant select on public.partner_swaps to authenticated;
grant all on public.partner_swaps to service_role;
create policy "Only the two partners can read" on public.partner_swaps for select to authenticated using (
    exists (select 1 from public.league_members m where m.id in (partner_swaps.from_member_id, partner_swaps.to_member_id) and m.user_id = (select auth.uid())));
create policy "Only signed-in members can read" on public.partner_swaps as restrictive for select to anon, authenticated using ((select public.may_read_leagues()));
create trigger site_closed_guard before insert or update or delete on public.partner_swaps for each statement execute function public.site_closed_guard();
create trigger members_only_guard before insert or update or delete on public.partner_swaps for each statement execute function public.members_only_guard();
create trigger test_date_write_guard before insert or update or delete on public.partner_swaps for each row execute function public.test_date_write_guard();

-- Turning it off ends the asks nobody has answered.
create function public.set_partner_swaps(p_league bigint, p_on boolean) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare l public.leagues := public.league_for_host(p_league, 'change league settings');
begin
    if l.format <> 'duel' then
        raise exception 'Partner swaps are only for Duel leagues' using errcode = 'check_violation';
    end if;
    if p_on is null or p_on = coalesce(l.partner_swaps, true) then return; end if;
    update public.leagues set partner_swaps = p_on, settings_updated_at = now() where id = p_league;
    if not p_on then
        update public.partner_swaps set status = 'cancelled', result_note = 'The league host turned off partner swaps', updated_at = now()
         where league_id = p_league and status = 'pending';
    end if;
end $function$;

-- Why these two gymnasts can't change places now, or null. Doesn't look at anyone's waiver claims, which are private.
create function public.partner_swap_problem(p_from bigint, p_to bigint, p_give bigint, p_get bigint) returns text
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
    a public.league_members;
    b public.league_members;
    l public.leagues;
    v_season int := public.current_season();
    v_week int := public.current_lineup_week();
    v_last int;
    v_name text;
begin
    select * into a from public.league_members where id = p_from;
    select * into b from public.league_members where id = p_to;
    select * into l from public.leagues where id = a.league_id;
    if l.format <> 'duel' or l.trade_mode = 'none' or not coalesce(l.partner_swaps, true) then
        return 'This league doesn''t have partner swaps';
    elsif a.id is null or b.id is null or a.league_id <> b.league_id or a.group_no is null or a.group_no is distinct from b.group_no
          or not a.is_playing or not b.is_playing or public.team_is_removed(a.id) or public.team_is_removed(b.id) then
        return 'You two aren''t partners anymore';
    elsif not public.rosters_locked() then
        return 'Partner swaps open when Week 1 locks';
    elsif public.is_week_locked(v_season, v_week) then
        -- current_lineup_week() counts in whole weeks, so for an hour after a lock in daylight saving time it still says the old one.
        return format('Week %s just locked. Try again in an hour.', v_week);
    elsif public.app_now() < public.lineup_lock_at(v_season, v_week - 1) + interval '10 minutes' then
        -- process_missed_lineups() fills the week that just locked from the rosters, so they stay put until it has run.
        return format('Week %s just locked. Try again in 10 minutes.', v_week - 1);
    end if;
    select max(week_number) into v_last from public.ncaa_meets where season_year = v_season;
    if v_week > v_last then
        return 'The season is over, so rosters are final';
    elsif exists (select 1 from public.partner_swaps where status = 'done' and season_year = v_season and week_number = v_week
                    and (from_member_id in (p_from, p_to) or to_member_id in (p_from, p_to))) then
        return 'You two already swapped this week';
    end if;
    select g.first_name || ' ' || g.last_name into v_name from public.gymnasts g
     where (g.id = p_give and not exists (select 1 from public.roster_gymnasts where league_member_id = p_from and gymnast_id = p_give))
        or (g.id = p_get and not exists (select 1 from public.roster_gymnasts where league_member_id = p_to and gymnast_id = p_get)) limit 1;
    if v_name is not null then
        return v_name || ' isn''t on that team anymore';
    end if;
    select g.first_name || ' ' || g.last_name into v_name from public.roster_gymnasts r join public.gymnasts g on g.id = r.gymnast_id
     where ((r.league_member_id = p_from and g.id = p_give) or (r.league_member_id = p_to and g.id = p_get))
       and r.created_at >= public.lineup_lock_at(v_season, v_week - 1) limit 1;
    if v_name is not null then
        return format('%s joined the team this week, so she can''t be swapped until Week %s locks', v_name, v_week);
    end if;
    return null;
end $function$;

-- One roster change at a time in a league. Lineups being saved for either team finish first, so she can't be left in one.
-- The league first and then the lineups, with "no key", like process_missed_lineups(): the other way round, the two can block each other.
create function public.lock_for_swap(p_league bigint, p_from bigint, p_to bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    perform pg_advisory_xact_lock(hashtext('waivers'), p_league::int);
    perform 1 from public.leagues where id = p_league for no key update;
    perform pg_advisory_xact_lock(hashtext('replace_lineups'), least(p_from, p_to)::int);
    perform pg_advisory_xact_lock(hashtext('replace_lineups'), greatest(p_from, p_to)::int);
end $function$;

-- Moves them, as one entry in History. The rules on rosters (size, draft pool, one per school) have their say here.
create function public.do_partner_swap(p_league bigint, p_from bigint, p_to bigint, p_give bigint, p_get bigint) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_tx bigint := public.begin_roster_tx(p_league, 'trade', 'Partner swap');
begin
    delete from public.roster_gymnasts where league_member_id = p_from and gymnast_id = p_give;
    delete from public.roster_gymnasts where league_member_id = p_to and gymnast_id = p_get;
    insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (p_league, p_from, p_get), (p_league, p_to, p_give);
    perform public.end_roster_tx();
    return v_tx;
end $function$;

create function public.ask_partner_swap(p_member bigint, p_give bigint, p_get bigint) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members;
    v_to bigint;
    v_problem text;
    v_season int := public.current_season();
    v_week int := public.current_lineup_week();
    v_id bigint;
begin
    select * into m from public.league_members where id = p_member and user_id = auth.uid();
    if m.id is null then
        raise exception 'You can only ask for your own team' using errcode = '42501';
    end if;
    select id into v_to from public.league_members where league_id = m.league_id and group_no = m.group_no and id <> m.id;
    perform public.lock_for_swap(m.league_id, m.id, v_to);
    v_problem := public.partner_swap_problem(m.id, v_to, p_give, p_get);
    if v_problem is not null then
        raise exception '%', v_problem using errcode = 'check_violation';
    elsif p_give is null or p_get is null then
        raise exception 'Pick one gymnast from each team' using errcode = 'check_violation';
    elsif exists (select 1 from public.waiver_claims where league_member_id = m.id and status = 'pending' and drop_gymnast_id = p_give) then
        raise exception 'She''s the one you''d drop in a waiver claim. Change that claim first.' using errcode = 'check_violation';
    elsif exists (select 1 from public.partner_swaps where status = 'pending' and season_year = v_season and week_number = v_week
                    and (from_member_id in (m.id, v_to) or to_member_id in (m.id, v_to))) then
        raise exception 'One of you has already asked for a swap. Answer or withdraw that one first.' using errcode = 'check_violation';
    elsif (select count(*) from public.partner_swaps where from_member_id = m.id and created_at > now() - interval '1 day') >= 20 then
        raise exception 'That''s a lot of swap requests for one day. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    -- Tries the swap and takes it back, so nobody is asked for one the league's rules don't allow.
    begin
        perform public.do_partner_swap(m.league_id, m.id, v_to, p_give, p_get);
        raise exception using errcode = 'PSWAP';
    exception when sqlstate 'PSWAP' then null;
    end;
    insert into public.partner_swaps (league_id, from_member_id, to_member_id, give_id, get_id, season_year, week_number)
    values (m.league_id, m.id, v_to, p_give, p_get, v_season, v_week) returning id into v_id;
    return v_id;
end $function$;

-- Says how it ended: done, declined, or failed when it can't happen anymore. Answering twice changes nothing.
create function public.answer_partner_swap(p_id bigint, p_yes boolean) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    s public.partner_swaps;
    v_problem text;
    v_tx bigint;
begin
    select * into s from public.partner_swaps where id = p_id;
    if s.id is null or not exists (select 1 from public.league_members where id = s.to_member_id and user_id = auth.uid()) then
        raise exception 'Only the partner who was asked can answer' using errcode = '42501';
    end if;
    perform public.lock_for_swap(s.league_id, s.from_member_id, s.to_member_id);
    select * into s from public.partner_swaps where id = p_id for update;
    if s.status <> 'pending' then
        return s.status;
    elsif p_yes is null then
        raise exception 'Say yes or no' using errcode = 'check_violation';
    elsif not p_yes then
        update public.partner_swaps set status = 'declined', updated_at = now() where id = p_id;
        return 'declined';
    end if;
    if (s.season_year, s.week_number) is distinct from (public.current_season(), public.current_lineup_week()) then
        v_problem := format('Week %s has locked, so this swap is off', s.week_number);
    else
        v_problem := public.partner_swap_problem(s.from_member_id, s.to_member_id, s.give_id, s.get_id);
    end if;
    if v_problem is null and exists (select 1 from public.waiver_claims where league_member_id = s.to_member_id and status = 'pending' and drop_gymnast_id = s.get_id) then
        raise exception 'She''s the one you''d drop in a waiver claim. Change that claim first.' using errcode = 'check_violation';
    end if;
    if v_problem is null then
        begin
            v_tx := public.do_partner_swap(s.league_id, s.from_member_id, s.to_member_id, s.give_id, s.get_id);
        exception when check_violation then
            v_problem := sqlerrm;
        end;
    end if;
    update public.partner_swaps set status = case when v_problem is null then 'done' else 'failed' end, result_note = v_problem, transaction_id = v_tx, updated_at = now()
     where id = p_id;
    return case when v_problem is null then 'done' else 'failed' end;
end $function$;

create function public.cancel_partner_swap(p_id bigint) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare s public.partner_swaps;
begin
    select * into s from public.partner_swaps where id = p_id for update;
    if s.id is null or not exists (select 1 from public.league_members where id = s.from_member_id and user_id = auth.uid()) then
        raise exception 'Only the partner who asked can withdraw it' using errcode = '42501';
    elsif s.status = 'pending' then
        update public.partner_swaps set status = 'cancelled', updated_at = now() where id = p_id;
        return 'cancelled';
    end if;
    return s.status;
end $function$;

revoke all on function public.partner_swap_problem(bigint, bigint, bigint, bigint), public.do_partner_swap(bigint, bigint, bigint, bigint, bigint),
    public.lock_for_swap(bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.set_partner_swaps(bigint, boolean), public.ask_partner_swap(bigint, bigint, bigint), public.answer_partner_swap(bigint, boolean),
    public.cancel_partner_swap(bigint) from public, anon;
grant execute on function public.set_partner_swaps(bigint, boolean), public.ask_partner_swap(bigint, bigint, bigint), public.answer_partner_swap(bigint, boolean),
    public.cancel_partner_swap(bigint) to authenticated;

-- A lineup save that started before a roster change waits for it, then checks the roster again.
select pg_temp.edit('public.enforce_lineup_up_cap()', 'perform pg_advisory_xact_lock(hashtext(''replace_lineups''), new.league_member_id::int);',
    'perform pg_advisory_xact_lock(hashtext(''replace_lineups''), new.league_member_id::int);
    perform 1 from public.leagues where id = new.league_id for key share;
    if auth.uid() is not null and not exists (select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = new.gymnast_id) then
        raise exception ''Your team just changed. Refresh and set your lineup again.'' using errcode = ''check_violation'';
    end if;');

select pg_temp.edit('public.log_league_rules()', '''any_reason_swaps'',', '''any_reason_swaps'', ''partner_swaps'',');
select pg_temp.edit('league_backups.tables()', '(18, ''partner_links'', ''league_member_id in (select id from public.league_members where league_id = $1)'')',
    '(18, ''partner_links'', ''league_member_id in (select id from public.league_members where league_id = $1)''),
           (19, ''partner_swaps'', ''league_id = $1'')');
-- A copy can hold a swap with someone who has deleted their account since.
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', 'where m.id = x.league_member_id)'' else '''' end)',
    'where m.id = x.league_member_id)''
                 when r.t = ''partner_swaps'' then ''where 2 = (select count(*) from public.league_members m where m.id in (x.from_member_id, x.to_member_id))'' else '''' end)');
notify pgrst, 'reload schema';
commit;
