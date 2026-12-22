-- Two trade settings for waiver leagues. Existing leagues keep the rules they have.
--   any_reason_swaps:   teams can ask the league host for a swap for any reason, not just injuries, beside
--                       the waiver wire. Goes with manual_injury_trades = true, which opens requests.
--   waiver_start_week:  the first week waivers count for. 2 is how it has always worked: claims open when
--                       Week 1 locks and first run before Week 2 locks. 5 = claims open when Week 4 locks.

alter table public.leagues add column if not exists any_reason_swaps boolean not null default false;
alter table public.leagues add column if not exists waiver_start_week int not null default 2;
alter table public.leagues drop constraint if exists leagues_waiver_start_week_check;
alter table public.leagues add constraint leagues_waiver_start_week_check check (waiver_start_week between 2 and 20);
-- Browsers read leagues column by column (the invite code is hidden), so each new column needs its own grant.
grant select (any_reason_swaps, waiver_start_week) on public.leagues to anon, authenticated;
grant insert (any_reason_swaps, waiver_start_week) on public.leagues to authenticated;

-- When a waiver league starts taking claims.
create or replace function public.waivers_open_at(p_league bigint)
returns timestamptz language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select public.lineup_lock_at(public.current_season(), l.waiver_start_week - 1)
      from public.leagues l where l.id = p_league
$function$;

create or replace function public.next_waiver_run(p_league bigint)
returns timestamptz language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select public.waiver_slot(l.waiver_process_day, greatest(public.app_now(), public.waivers_open_at(l.id)), true)
      from public.leagues l where l.id = p_league and l.trade_mode = 'waiver'
$function$;

-- Small edits to longer functions, made on the version that is live. Stops if one has changed.
do $do$
declare
    e record;
    v_def text;
begin
    for e in select * from (values
        ('public.process_due_waivers()',
         $a$        continue when v_slot < public.lineup_lock_at(public.current_season(), 1);$a$,
         $b$        continue when v_slot < public.waivers_open_at(l.id);$b$),
        ('public.process_waivers_now(bigint, uuid)',
         $a$    perform pg_advisory_xact_lock(hashtext('waivers'), p_league::int);$a$,
         $b$    if public.app_now() < public.waivers_open_at(p_league) then
        raise exception 'Waivers haven''t started in this league yet' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtext('waivers'), p_league::int);$b$),
        ('public.validate_waiver_claim()',
         $a$        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then$a$,
         $b$        if tg_op = 'INSERT' and public.app_now() < public.waivers_open_at(new.league_id) then
            raise exception 'Waivers start in Week %. You can put in claims once Week % locks.', v_league.waiver_start_week, v_league.waiver_start_week - 1 using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.add_gymnast_id) then$b$),
        -- A swap the host approved can now be how the team got her.
        ('public.run_waivers_internal(bigint, timestamp with time zone, uuid, uuid)',
         $a$'You already got this gymnast with another claim'$a$,
         $b$'This gymnast is already on your team'$b$),
        ('public.update_league_settings(bigint, jsonb)',
         $a$    update public.leagues set
        name = $a$,
         $b$    if (p_patch->>'waiver_start_week')::int <> v_league.waiver_start_week
       and v_league.trade_mode = 'waiver' and public.app_now() >= public.waivers_open_at(p_league) then
        raise exception 'Waivers have already started in this league' using errcode = 'check_violation';
    end if;

    update public.leagues set
        any_reason_swaps = coalesce((p_patch->>'any_reason_swaps')::boolean, any_reason_swaps),
        season_ending_only = season_ending_only and not coalesce((p_patch->>'any_reason_swaps')::boolean, false),
        waiver_start_week = coalesce((p_patch->>'waiver_start_week')::int, waiver_start_week),
        name = $b$),
        -- Requests nobody can answer any more are canceled, not only when all trades are turned off.
        ('public.update_league_settings(bigint, jsonb)',
         $a$    if p_patch->>'trade_mode' = 'none' then
        update public.trade_requests set status = 'cancelled', result_note = 'League turned off trades', updated_at = now()$a$,
         $b$    if public.trade_requests_open(p_league) is false then
        update public.trade_requests set status = 'cancelled', result_note = 'League turned off trade requests', updated_at = now()$b$)
    ) as t(fn, old_text, new_text) loop
        v_def := pg_get_functiondef(e.fn::regprocedure);
        continue when position(e.new_text in v_def) > 0; -- already applied
        if (length(v_def) - length(replace(v_def, e.old_text, ''))) <> length(e.old_text) then
            raise exception '% is not the version this change was written for', e.fn;
        end if;
        execute replace(v_def, e.old_text, e.new_text);
    end loop;
end $do$;
