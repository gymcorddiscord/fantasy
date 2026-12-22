-- League option: no trades at all. Saved as leagues.trade_mode = 'none'.
-- The older value 'no_trades' means "host-approved trades" and keeps working as it did.
-- The league host can still fix a mistake with commissioner_roster_move; it shows in History.

alter table public.leagues drop constraint if exists leagues_trade_mode_check;
alter table public.leagues add constraint leagues_trade_mode_check check (trade_mode in ('no_trades', 'waiver', 'none'));

-- Teams can ask for swaps in host-approved leagues, and in waiver leagues that allow injury swaps.
create or replace function public.trade_requests_open(p_league bigint)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select l.trade_mode = 'no_trades' or (l.trade_mode = 'waiver' and coalesce(l.manual_injury_trades, false))
      from public.leagues l where l.id = p_league
$function$;

-- In a no-trades league, rosters lock when its draft on this site finishes, or when Week 1 locks if
-- players add their own teams.
create or replace function public.no_trades_locked(p_league bigint)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select l.trade_mode = 'none'
           and (public.rosters_locked() or (l.draft_style <> 'previously_drafted' and l.autodraft_completed_at is not null))
      from public.leagues l where l.id = p_league
$function$;

-- Small edits to three longer functions, made on the version that is live. Stops if one has changed.
do $do$
declare
    e record;
    v_def text;
begin
    for e in select * from (values
        ('public.enforce_roster_rules()',
         $a$        if not v_priv and auth.uid() is not null and public.rosters_locked() then$a$,
         $b$        if not v_priv and auth.uid() is not null and public.no_trades_locked(new.league_id) then
            raise exception 'This league has no trades, so rosters are locked. Ask your league host if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked() then$b$),
        ('public.enforce_roster_rules()',
         $a$        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists$a$,
         $b$        if not v_priv and auth.uid() is not null and public.no_trades_locked(old.league_id)
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'This league has no trades, so rosters are locked. Ask your league host if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.rosters_locked()
           and exists$b$),
        ('public.request_trade(bigint, bigint[], bigint[], text)',
         $a$    if not public.trade_requests_open(p_league) then$a$,
         $b$    if exists (select 1 from public.leagues where id = p_league and trade_mode = 'none') then
        raise exception 'This league has no trades' using errcode = 'check_violation';
    end if;
    if not public.trade_requests_open(p_league) then$b$),
        ('public.update_league_settings(bigint, jsonb)',
         $a$    if coalesce(p_patch->>'trade_mode', v_league.trade_mode) <> 'waiver' then$a$,
         $b$    if p_patch->>'trade_mode' = 'none' then
        update public.trade_requests set status = 'cancelled', result_note = 'League turned off trades', updated_at = now()
         where league_id = p_league and status = 'pending';
    end if;

    if coalesce(p_patch->>'trade_mode', v_league.trade_mode) <> 'waiver' then$b$)
    ) as t(fn, old_text, new_text) loop
        v_def := pg_get_functiondef(e.fn::regprocedure);
        continue when position(e.new_text in v_def) > 0; -- already applied
        if (length(v_def) - length(replace(v_def, e.old_text, ''))) <> length(e.old_text) then
            raise exception '% is not the version this change was written for', e.fn;
        end if;
        execute replace(v_def, e.old_text, e.new_text);
    end loop;
end $do$;
