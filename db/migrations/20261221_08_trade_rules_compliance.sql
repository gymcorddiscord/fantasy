-- Trade rules compliance (Dec 21 2026)
-- 1. No waiver claims or trade requests before Week 1 locks (rosters are open then).
-- 2. Autodraft leagues: players can't add gymnasts straight to their roster before the
--    draft runs; they rank gymnasts on their draft list instead.

create or replace function public.enforce_roster_rules()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
    v_league public.leagues;
    v_count int;
    v_priv boolean := coalesce(current_setting('gymcord.privileged', true), '') = 'on';
begin
    if tg_op = 'INSERT' then
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id) then
            return new;
        end if;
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
        if not v_priv and auth.uid() is not null and v_league.draft_style = 'autodraft'
           and v_league.autodraft_completed_at is null and not public.is_admin() then
            raise exception 'This league drafts automatically. Add gymnasts to your draft list instead.' using errcode = 'check_violation';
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
end $function$;

create or replace function public.request_trade(p_league bigint, p_drop bigint[], p_add bigint[], p_reason text)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_me bigint; v_problem text; v_id bigint;
begin
    select id into v_me from public.league_members where league_id = p_league and user_id = auth.uid();
    if v_me is null then
        raise exception 'You are not in this league' using errcode = '42501';
    end if;
    if not public.trade_requests_open(p_league) then
        raise exception 'This league uses waiver claims for every roster change' using errcode = 'check_violation';
    end if;
    if not public.rosters_locked() then
        raise exception 'Trades open when the season starts. Until Week 1 locks, change your roster from your roster page.' using errcode = 'check_violation';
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
end $function$;

create or replace function public.validate_waiver_claim()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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
        if tg_op = 'INSERT' and not public.rosters_locked() then
            raise exception 'Waiver claims open when the season starts. Until Week 1 locks, change your roster from your roster page.' using errcode = 'check_violation';
        end if;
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
end $function$;
