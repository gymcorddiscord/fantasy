-- Undoes 20270425_slow_draft_when_full.sql. First run 20270323_slow_drafts_schedule.sql again, then put the site and bot back: the site can't load leagues without the column.
-- Leagues that were waiting for players have no start time after this. Their hosts set one on the Draft tab.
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

select pg_temp.edit('public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, integer, timestamptz)', 'v_league.autodraft_completed_at is null and v_league.autodraft_start_at is null and not (v_league.slow_draft and v_league.start_when_full) then', 'v_league.autodraft_completed_at is null and v_league.autodraft_start_at is null then');
select pg_temp.edit('public.discord_overdue()', $b$l.autodraft_completed_at is not null or public.slow_draft_begun(l) or public.discord_draft_time(l, d.draft_at) <= now() and not public.slow_draft_waits(l)$b$, $a$l.autodraft_completed_at is not null or public.discord_draft_time(l, d.draft_at) <= now()$a$);
select pg_temp.edit('public.discord_league_state(bigint)', $b$l.autodraft_completed_at is not null or public.slow_draft_begun(l) or not public.slow_draft_waits(l) and coalesce(public.discord_draft_time(l, d.draft_at) <= now(), not (l.slow_draft and l.start_when_full))$b$, $a$l.autodraft_completed_at is not null or coalesce(public.discord_draft_time(l, d.draft_at) <= now(), true)$a$);
select pg_temp.edit('public.log_league_rules()', $b$'slow_seconds', 'start_when_full', $b$, $a$'slow_seconds', $a$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $b$        'when_full', case when l.slow_draft and coalesce(d.phase, 'lobby') = 'lobby' then l.start_when_full end,
        'random', l.random_draft_order,$b$, $a$        'random', l.random_draft_order,$a$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'set random_draft_order = false, start_when_full = false,', 'set random_draft_order = false,');
select pg_temp.edit('public.slow_draft_settings(bigint, boolean)', 'set slow_draft = p_slow, start_when_full = start_when_full and p_slow where', 'set slow_draft = p_slow where');
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', '        autodraft_start_at = coalesce(v_draft_at, autodraft_start_at),
        start_when_full = start_when_full and v_draft_at is null,', '        autodraft_start_at = coalesce(v_draft_at, autodraft_start_at),');
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $b$    if (p_patch->>'start_when_full')::boolean then
        if v_league.slow_draft is not true or v_league.max_teams is null then
            raise exception 'Only a slow draft with a team limit can wait for a full league' using errcode = 'check_violation';
        end if;
        if v_league.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = p_league and phase <> 'lobby') then
            raise exception 'The draft has already started' using errcode = 'check_violation';
        end if;
        update public.leagues set start_when_full = true, autodraft_start_at = null where id = p_league and not start_when_full;
    end if;
    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);$b$, $a$    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);$a$);
select pg_temp.edit('public.live_draft_begin(bigint)', $b$    if exists (select 1 from public.leagues where id = p_league and slow_draft and (start_when_full or autodraft_start_at is null or autodraft_start_at > clock_timestamp())) then
        perform set_config('gymcord.live_draft', 'on', true);
        update public.leagues set start_when_full = false, autodraft_start_at = clock_timestamp() where id = p_league;
        perform set_config('gymcord.live_draft', '', true);
    end if;
    delete from public.live_draft_spins where league_id = p_league;$b$, '    delete from public.live_draft_spins where league_id = p_league;');
select pg_temp.edit('public.process_live_drafts()', 'if exists (select 1 from public.leagues l where l.id = r.league_id and l.slow_draft and l.autodraft_start_at <= clock_timestamp() and public.slow_draft_full(l)) then', 'if exists (select 1 from public.leagues where id = r.league_id and slow_draft and autodraft_start_at <= clock_timestamp()) then');
select pg_temp.edit('public.process_live_drafts()', '    perform public.slow_drafts_wait();
    for r in select l.id as league_id from public.leagues l left join public.live_drafts x', '    for r in select l.id as league_id from public.leagues l left join public.live_drafts x');
drop function public.slow_drafts_hurry_claim();
drop function public.slow_drafts_hurry_due();
drop function public.slow_drafts_wait();
drop function public.slow_draft_waits(public.leagues);
drop function public.slow_draft_begun(public.leagues);
drop function public.slow_draft_full(public.leagues);
alter table public.league_discord drop column waiting_told_at;
alter table public.leagues drop column start_when_full;
notify pgrst, 'reload schema';
commit;
