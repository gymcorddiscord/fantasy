-- Live drafts: pause instead of picking when nobody has the draft room open.
-- Apply only while no draft is running: select count(*) from live_drafts where phase = 'live';
alter table public.live_drafts add column if not exists auto_paused boolean not null default false;

-- True when nobody (player, or a host without a team) has had the room open for 2 minutes.
create or replace function public.live_draft_room_empty(p_league bigint)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
    select not exists (select 1 from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                        where m.league_id = p_league and s.seen_at > clock_timestamp() - interval '2 minutes')
$function$;
revoke all on function public.live_draft_room_empty(bigint) from public, anon, authenticated;
grant execute on function public.live_draft_room_empty(bigint) to service_role;

CREATE OR REPLACE FUNCTION public.live_draft_autopick(p_league bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    d public.live_drafts;
    v_team bigint;
    v_pick bigint;
    v_on boolean;
begin
    select * into d from public.live_drafts where league_id = p_league;
    v_team := public.live_draft_team(d, d.n);
    v_on := coalesce((select autopick from public.live_draft_seats where league_member_id = v_team), false);
    -- Nobody is here and this player didn't choose autopick: wait for people to come back instead of picking for them.
    if public.live_draft_room_empty(p_league)
       and exists (select 1 from public.league_members where id = v_team)
       and not exists (select 1 from public.live_draft_seats where league_member_id = v_team and autopick and missed < 2) then
        update public.live_drafts
           set paused_ms = d.seconds * 1000, turn_ends_at = null, auto_at = null, auto_paused = true
         where league_id = p_league;
        return;
    end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_sync(p_league bigint, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer, p_here boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     where p_here and m.league_id = p_league and m.user_id = auth.uid() and l.draft_style = 'live' and l.autodraft_completed_at is null;
    if v_member is not null then
        insert into public.live_draft_seats (league_member_id, seen_at) values (v_member, now())
        on conflict (league_member_id) do update set seen_at = now()
          where live_draft_seats.seen_at is null or live_draft_seats.seen_at < now() - interval '15 seconds';
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_pause(p_league bigint, p_paused boolean, p_have integer DEFAULT NULL::integer, p_undos integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, false);
    -- Any player can restart a draft that paused itself. Everything else is up to the host.
    if not public.is_commissioner(p_league)
       and (p_paused or not d.auto_paused
            or not exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid() and is_playing)) then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    if d.phase = 'live' and p_paused and d.paused_ms is null then
        update public.live_drafts
           set paused_ms = greatest(1000, extract(epoch from turn_ends_at - clock_timestamp()) * 1000)::int, turn_ends_at = null, auto_at = null
         where league_id = p_league;
    elsif d.phase = 'live' and not p_paused and d.paused_ms is not null then
        update public.live_drafts set auto_paused = false where league_id = p_league;
        perform public.live_draft_set_clock(p_league, d.paused_ms);
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_undo(p_league bigint, p_n integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
       set n = d.n - 1, undos = d.undos + 1, turn_ends_at = null, auto_at = null, paused_ms = d.seconds * 1000, auto_paused = false
     where league_id = p_league;
    return public.live_draft_view(p_league, null, null);
end $function$;

CREATE OR REPLACE FUNCTION public.live_draft_view(p_league bigint, p_have integer, p_undos integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        'auto_paused', coalesce(d.auto_paused, false),
        'autopick', coalesce((select s.autopick from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                               where m.league_id = l.id and m.user_id = auth.uid()), false),
        'here', coalesce((select jsonb_agg(m.id) from public.live_draft_seats s join public.league_members m on m.id = s.league_member_id
                           where m.league_id = l.id and m.is_playing and s.seen_at > now() - interval '40 seconds'), '[]'),
        'from', x.from_n,
        'picks', coalesce((select jsonb_agg(jsonb_build_array(p.league_member_id, p.gymnast_id, p.auto) order by p.n)
                             from public.live_draft_picks p where p.league_id = l.id and p.n >= x.from_n), '[]'))
      from public.leagues l
      left join public.live_drafts d on d.league_id = l.id
      cross join lateral (select case when p_undos is distinct from coalesce(d.undos, 0) or p_have is null or p_have > coalesce(d.n, 0)
                                      then 0 else greatest(p_have, 0) end from_n) x
     where l.id = p_league
$function$;
