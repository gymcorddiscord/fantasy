-- The league host can cancel a live draft that has started, once it's paused. Everyone goes back to the waiting page.
-- The picks come off the rosters and stay readable in League History. Draft lists and the turn order don't change:
-- a random order isn't drawn again, so canceling can't get the host a better spot.
begin;
set local lock_timeout = '3s';

do $$
begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Wait until it''s done.';
    end if;
end $$;

-- A canceled draft keeps its League History entry and its picks, under its own name.
alter table public.league_transactions drop constraint league_transactions_kind_check;
alter table public.league_transactions add constraint league_transactions_kind_check
    check (kind in ('add', 'drop', 'waiver', 'trade', 'commissioner', 'autodraft', 'rules', 'left', 'draft_canceled'));

-- Replaces one piece of a function as it is now, and stops everything if that piece isn't there exactly once.
create or replace function pg_temp.cancel_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

-- `p_n` is how many picks the host saw when they agreed to throw them out.
create function public.live_draft_cancel(p_league bigint, p_n integer) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    d public.live_drafts;
    v_tx bigint;
begin
    d := public.live_draft_lock(p_league, true);
    -- A second tap finds the draft already canceled.
    if d.phase = 'lobby' then return public.live_draft_view(p_league, null, null); end if;
    if d.phase <> 'live' then
        raise exception 'The draft is finished, so it can''t be canceled' using errcode = 'check_violation';
    end if;
    if d.paused_ms is null then
        raise exception 'Pause the draft first' using errcode = 'check_violation';
    end if;
    if p_n is distinct from d.n then
        raise exception 'Someone picked in the meantime. Check the draft and try again.' using errcode = 'check_violation';
    end if;

    v_tx := d.tx_id;
    if v_tx is null then
        insert into public.league_transactions (league_id, kind, actor_id) values (p_league, 'draft_canceled', auth.uid()) returning id into v_tx;
    end if;
    perform set_config('gymcord.tx_id', v_tx::text, true);
    perform set_config('gymcord.privileged', 'on', true);
    perform set_config('gymcord.live_draft', 'on', true);
    delete from public.roster_gymnasts where league_id = p_league;
    -- A draft that ran past a lock can have lineups, and those gymnasts must not score for a team they're no longer on.
    delete from public.lineup_selections where league_member_id in (select id from public.league_members where league_id = p_league);
    -- The drawn order becomes the league's own order. A planned time that has passed goes away until the host sets a new one.
    update public.leagues set random_draft_order = false, autodraft_start_at = case when autodraft_start_at > now() then autodraft_start_at end where id = p_league;
    perform set_config('gymcord.live_draft', '', true);
    perform public.end_roster_tx();
    -- History keeps who was picked, not that they were taken off again.
    delete from public.league_transaction_items where transaction_id = v_tx and action = 'drop';
    update public.league_transactions
       set kind = 'draft_canceled', actor_id = auth.uid(), note = null, created_at = now(),
           changes = jsonb_build_array(jsonb_build_object('what', 'draft_canceled', 'picks', d.n))
     where id = v_tx;

    delete from public.live_draft_picks where league_id = p_league;
    -- Autopick that came on by itself after missed turns goes off again. Someone who chose it keeps it.
    update public.live_draft_seats s set missed = 0, autopick = s.autopick and s.missed < 2
      from public.league_members m where m.id = s.league_member_id and m.league_id = p_league;
    update public.live_drafts
       set phase = 'lobby', team_ids = '{}', rounds = 0, n = 0, undos = d.undos + 1, turn_ends_at = null, auto_at = null,
           paused_ms = null, auto_paused = false, tx_id = null, started_at = null, completed_at = null
     where league_id = p_league;
    return public.live_draft_view(p_league, null, null);
end $function$;
revoke all on function public.live_draft_cancel(bigint, integer) from public, anon, authenticated;
grant execute on function public.live_draft_cancel(bigint, integer) to authenticated;

-- The draft time going away is part of the cancellation, not a rule change of its own.
select pg_temp.cancel_edit('public.log_league_rules()', 'if auth.uid() is null or not exists', 'if auth.uid() is null or coalesce(current_setting(''gymcord.live_draft'', true), '''') = ''on'' or not exists');

-- While everyone waits for the new start: who canceled, how many picks went, and how many times it has happened.
-- The planned time goes along, so a new one reaches pages that are already open.
select pg_temp.cancel_edit('public.live_draft_view(bigint, integer, integer)', '''phase'', coalesce(d.phase, ''lobby''),', '''phase'', coalesce(d.phase, ''lobby''),
        ''canceled'', case when coalesce(d.phase, ''lobby'') = ''lobby'' then
            (select jsonb_build_object(''by'', (select display_name from public.profiles where id = t.actor_id), ''by_id'', t.actor_id,
                                       ''picks'', t.changes -> 0 -> ''picks'', ''at'', floor(extract(epoch from t.created_at) * 1000), ''times'', count(*) over ())
               from public.league_transactions t where t.league_id = l.id and t.kind = ''draft_canceled''
              order by t.id desc limit 1) end,
        ''start_at'', case when coalesce(d.phase, ''lobby'') = ''lobby'' then floor(extract(epoch from l.autodraft_start_at) * 1000) end,');
commit;
