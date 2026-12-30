-- Takes back 20270405_wheel_drafts.sql. Put the site and the bot back first. Leagues with a wheel become ordinary live or slow drafts,
-- also one that's in the middle of its draft: every pick stays. Run it while no live draft is running.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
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
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', $new$'live_draft_seats', 'live_draft_picks', 'live_draft_spins',$new$, $old$'live_draft_seats', 'live_draft_picks',$old$);
select pg_temp.edit('league_backups.tables()', $new$(21, 'injury_draft_gymnasts', 'league_id = $1'),
           (22, 'live_draft_spins', 'league_id = $1')$new$, $old$(21, 'injury_draft_gymnasts', 'league_id = $1')$old$);
select pg_temp.edit('public.draft_reminders_claim()', $new$'draft_style', v_style, 'wheel', (select draft_wheel from public.leagues where id = r.league_id),$new$, $old$'draft_style', v_style,$old$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $new$'timed_out', p.timed_out, 'auto', p.auto,
                                                          'spun', (select t.short_name from public.live_draft_spins s join public.ncaa_teams t on t.id = s.ncaa_team_id where s.league_id = p.league_id and s.n = p.n),$new$, $old$'timed_out', p.timed_out, 'auto', p.auto,$old$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $new$'kind', v_kind, 'wheel', d.wheel, 'n', d.n,$new$, $old$'kind', v_kind, 'n', d.n,$old$);
select pg_temp.edit('public.log_league_rules()', $new$'slow_draft', 'draft_wheel', 'pool_limit'$new$, $old$'slow_draft', 'pool_limit'$old$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $new$        'wheel', case when v_phase = 'lobby' then l.draft_wheel else d.wheel end,
        'spin', case when v_phase <> 'lobby' and d.wheel is not null then public.live_draft_spin_view(l.id, d.n) end,
        'n', coalesce(d.n, 0),$new$, $old$        'n', coalesce(d.n, 0),$old$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $new$        'wheel', case when coalesce(d.phase, 'lobby') = 'lobby' then l.draft_wheel else d.wheel end,
        'spin', case when d.wheel is not null then public.live_draft_spin_view(l.id, d.n) end,
        'n', coalesce(d.n, 0),$new$, $old$        'n', coalesce(d.n, 0),$old$);
select pg_temp.edit('public.live_draft_undo(bigint, integer)', $new$    if d.wheel = 'gymnast' then raise exception 'The wheel picked, so there''s nothing to undo' using errcode = 'check_violation'; end if;
    -- A double tap takes back one pick, not two.$new$, $old$    -- A double tap takes back one pick, not two.$old$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $new$    perform public.live_draft_apply(p_league, v_pick, true, not v_on);
    if v_spin.gymnast_id is not null then
        update public.live_drafts set turn_ends_at = turn_ends_at + interval '6 seconds', auto_at = auto_at + interval '6 seconds' where league_id = p_league and auto_at > turn_ends_at - interval '1 second';
    end if;$new$, $old$    perform public.live_draft_apply(p_league, v_pick, true, not v_on);$old$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $new$         where g.active and (v_spin.ncaa_team_id is null or g.ncaa_team_id = v_spin.ncaa_team_id) and (v_spin.gymnast_id is null or g.id = v_spin.gymnast_id) and not exists$new$, $old$         where g.active and not exists$old$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $new$     where e.league_member_id = v_team and (v_spin.ncaa_team_id is null or g.ncaa_team_id = v_spin.ncaa_team_id) and (v_spin.gymnast_id is null or g.id = v_spin.gymnast_id)
$new$, $old$     where e.league_member_id = v_team
$old$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $new$    if d.wheel is not null and exists (select 1 from public.league_members where id = v_team) then
        v_spin := public.live_draft_draw(p_league, true);
    end if;
    select e.gymnast_id into v_pick$new$, $old$    select e.gymnast_id into v_pick$old$);
select pg_temp.edit('public.live_draft_autopick(bigint)', $new$    v_on boolean;
    v_spin public.live_draft_spins;
begin$new$, $old$    v_on boolean;
begin$old$);
select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', $new$    if d.wheel = 'gymnast' then
        raise exception 'The wheel picks in this draft. Spin it instead.' using errcode = 'check_violation';
    elsif d.wheel = 'school' then
        if not exists (select 1 from public.live_draft_spins where league_id = p_league and n = d.n) then
            raise exception 'Spin the wheel first. If you don''t see it, refresh the page.' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from public.live_draft_spins s join public.gymnasts g on g.ncaa_team_id = s.ncaa_team_id
                        where s.league_id = p_league and s.n = d.n and g.id = p_gymnast) then
            raise exception 'The wheel landed on %. Pick someone from there.', (select t.short_name from public.live_draft_spins s join public.ncaa_teams t on t.id = s.ncaa_team_id
                                                                                 where s.league_id = p_league and s.n = d.n) using errcode = 'check_violation';
        end if;
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$new$, $old$    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$old$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $new$slow = false, wheel = null, seconds =$new$, $old$slow = false, seconds =$old$);
select pg_temp.edit('public.live_draft_begin(bigint)', $new$    delete from public.live_draft_spins where league_id = p_league;
    v_tx := public.begin_roster_tx($new$, $old$    v_tx := public.begin_roster_tx($old$);
select pg_temp.edit('public.live_draft_begin(bigint)', $new$slow = l.slow_draft, wheel = l.draft_wheel,$new$, $old$slow = l.slow_draft,$old$);
drop trigger leagues_guard_draft_wheel on public.leagues;
drop function public.guard_draft_wheel(), public.wheel_settings(bigint, text), public.live_draft_spin(bigint, int, int, int),
    public.live_draft_spin_view(bigint, int), public.live_draft_draw(bigint, boolean), public.wheel_gymnasts(bigint, bigint);
drop table public.live_draft_spins;
alter table public.live_drafts drop column wheel;
alter table public.leagues drop column draft_wheel;
notify pgrst, 'reload schema';
commit;
