-- Slow drafts wait until the league is full.
--   * leagues.start_when_full: no start time. The draft starts 30 minutes after the last spot is taken.
--   * A slow draft with a start time that still has open spots by then turns into one of those.
--   * If someone leaves in those 30 minutes, it waits again. The host can always start it with the teams that are in.
--   * A league without a team limit has no last spot, so it starts at its time, as before.
--   * slow_drafts_hurry_claim() tells the bot which hosts to nudge: 3 days and 1 day before everything has to be drafted.
-- Drafts that are running don't change. After the new bot is up, run 20270425_slow_draft_when_full_schedule.sql. Undo: 20270425_slow_draft_when_full_UNDO.sql.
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

alter table public.leagues add column start_when_full boolean not null default false;
grant select (start_when_full) on public.leagues to anon, authenticated;
alter table public.league_discord add column waiting_told_at timestamptz;   -- the last time the bot told the host that time is running out

create function public.slow_draft_full(l public.leagues) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select l.max_teams is null or (select count(*) from public.playing_teams(l.id)) >= public.league_team_limit(l)
$$;

create function public.slow_draft_begun(l public.leagues) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select l.slow_draft and exists (select 1 from public.live_drafts where league_id = l.id and phase <> 'lobby')
$$;

-- True while a slow draft is held back by open spots.
create function public.slow_draft_waits(l public.leagues) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select l.slow_draft and l.max_teams is not null and l.autodraft_completed_at is null and (l.start_when_full or l.autodraft_start_at is not null)
       and not exists (select 1 from public.live_drafts where league_id = l.id and phase <> 'lobby') and not public.slow_draft_full(l)
$$;

-- Every minute, before drafts start: who waits, and who has just filled up. Leagues with nothing to change aren't locked,
-- and one that somebody is saving right now has its turn a minute later.
create function public.slow_drafts_wait() returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    l public.leagues;
    v_id bigint;
begin
    for v_id in select x.id from public.leagues x
                 where x.slow_draft and x.autodraft_completed_at is null and x.max_teams is not null and (x.start_when_full or x.autodraft_start_at <= clock_timestamp())
                   and not exists (select 1 from public.live_drafts d where d.league_id = x.id and d.phase <> 'lobby')
                   and public.slow_draft_full(x) = (x.autodraft_start_at is null) order by x.id loop
        begin
            select * into l from public.leagues where id = v_id for no key update skip locked;
            continue when not found or not l.slow_draft or not (l.start_when_full or coalesce(l.autodraft_start_at <= clock_timestamp(), false))
                       or exists (select 1 from public.live_drafts where league_id = v_id and phase <> 'lobby');
            if public.slow_draft_full(l) then
                if l.start_when_full and l.autodraft_start_at is null then
                    update public.leagues set autodraft_start_at = date_trunc('minute', clock_timestamp()) + interval '30 minutes' where id = v_id;
                end if;
            elsif l.autodraft_start_at is not null then
                update public.leagues set start_when_full = true, autodraft_start_at = null where id = v_id;
            end if;
        exception when others then
            raise warning 'Slow draft % could not wait: %', v_id, sqlerrm;
        end;
    end loop;
end $$;

select pg_temp.edit('public.process_live_drafts()', '    for r in select l.id as league_id from public.leagues l left join public.live_drafts x', '    perform public.slow_drafts_wait();
    for r in select l.id as league_id from public.leagues l left join public.live_drafts x');
select pg_temp.edit('public.process_live_drafts()', 'if exists (select 1 from public.leagues where id = r.league_id and slow_draft and autodraft_start_at <= clock_timestamp()) then',
    'if exists (select 1 from public.leagues l where l.id = r.league_id and l.slow_draft and l.autodraft_start_at <= clock_timestamp() and public.slow_draft_full(l)) then');

-- A slow draft that starts by hand starts now, so nothing keeps saying it waits or starts later. No line in League History: the draft itself says it.
select pg_temp.edit('public.live_draft_begin(bigint)', '    delete from public.live_draft_spins where league_id = p_league;', $b$    if exists (select 1 from public.leagues where id = p_league and slow_draft and (start_when_full or autodraft_start_at is null or autodraft_start_at > clock_timestamp())) then
        perform set_config('gymcord.live_draft', 'on', true);
        update public.leagues set start_when_full = false, autodraft_start_at = clock_timestamp() where id = p_league;
        perform set_config('gymcord.live_draft', '', true);
    end if;
    delete from public.live_draft_spins where league_id = p_league;$b$);

-- ---------- The host ----------

select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);$a$,
$b$    if (p_patch->>'start_when_full')::boolean then
        if v_league.slow_draft is not true or v_league.max_teams is null then
            raise exception 'Only a slow draft with a team limit can wait for a full league' using errcode = 'check_violation';
        end if;
        if v_league.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = p_league and phase <> 'lobby') then
            raise exception 'The draft has already started' using errcode = 'check_violation';
        end if;
        update public.leagues set start_when_full = true, autodraft_start_at = null where id = p_league and not start_when_full;
    end if;
    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);$b$);
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', '        autodraft_start_at = coalesce(v_draft_at, autodraft_start_at),',
    '        autodraft_start_at = coalesce(v_draft_at, autodraft_start_at),
        start_when_full = start_when_full and v_draft_at is null,');
select pg_temp.edit('public.slow_draft_settings(bigint, boolean)', 'set slow_draft = p_slow where', 'set slow_draft = p_slow, start_when_full = start_when_full and p_slow where');
-- After a canceled draft the host picks a new time, or it would start again in half an hour.
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'set random_draft_order = false,', 'set random_draft_order = false, start_when_full = false,');
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$        'random', l.random_draft_order,$a$, $b$        'when_full', case when l.slow_draft and coalesce(d.phase, 'lobby') = 'lobby' then l.start_when_full end,
        'random', l.random_draft_order,$b$);
select pg_temp.edit('public.log_league_rules()', $a$'slow_seconds', $a$, $b$'slow_seconds', 'start_when_full', $b$);

-- ---------- The bot ----------

-- The post in #fantasy stays up while a league waits for players, and comes down when its draft starts, also by hand.
select pg_temp.edit('public.discord_league_state(bigint)', $a$l.autodraft_completed_at is not null or coalesce(public.discord_draft_time(l, d.draft_at) <= now(), true)$a$,
    $b$l.autodraft_completed_at is not null or public.slow_draft_begun(l) or not public.slow_draft_waits(l) and coalesce(public.discord_draft_time(l, d.draft_at) <= now(), not (l.slow_draft and l.start_when_full))$b$);
select pg_temp.edit('public.discord_overdue()', $a$l.autodraft_completed_at is not null or public.discord_draft_time(l, d.draft_at) <= now()$a$,
    $b$l.autodraft_completed_at is not null or public.slow_draft_begun(l) or public.discord_draft_time(l, d.draft_at) <= now() and not public.slow_draft_waits(l)$b$);
select pg_temp.edit('public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, integer, timestamptz)', 'v_league.autodraft_completed_at is null and v_league.autodraft_start_at is null then',
    'v_league.autodraft_completed_at is null and v_league.autodraft_start_at is null and not (v_league.slow_draft and v_league.start_when_full) then');

-- Leagues whose host should hear that time is running out: 3 days and 1 day before Week 1's deadline, not again in later weeks.
create function public.slow_drafts_hurry_due() returns table (league_id bigint, finish_by timestamptz) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select l.id, e.t from (select ((public.season_first_friday(public.current_season()) - 1) + time '12:00') at time zone 'America/New_York' as t) e
      join public.leagues l on l.slow_draft and l.start_when_full and l.autodraft_start_at is null and l.autodraft_completed_at is null
      join public.league_discord d on d.league_id = l.id and d.channel_id is not null and public.discord_posting_on(d.test)
     where now() between e.t - interval '3 days' and e.t and not public.site_is_closed()
       and (d.waiting_told_at is null or e.t - now() <= interval '1 day' and e.t - d.waiting_told_at > interval '1 day')
       and exists (select 1 from auth.identities i where i.user_id = l.commissioner_id and i.provider = 'discord')
       and public.slow_draft_waits(l)
$$;

-- Hands each nudge out once. The bot sends it to the league's channel.
create function public.slow_drafts_hurry_claim() returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    r record;
    v_all jsonb := '[]';
begin
    for r in select l.id, l.name, l.commissioner_id, d.channel_id, d.test, h.finish_by, public.league_team_limit(l) as spots, (select count(*) from public.playing_teams(l.id)) as teams
               from public.slow_drafts_hurry_due() h join public.leagues l on l.id = h.league_id join public.league_discord d on d.league_id = l.id
              order by l.id limit 10 for update of d skip locked loop
        continue when not exists (select 1 from public.slow_drafts_hurry_due() where league_id = r.id);
        update public.league_discord set waiting_told_at = now() where league_id = r.id;
        v_all := v_all || jsonb_build_object('league_id', r.id, 'league_name', r.name, 'channel_id', r.channel_id, 'test', r.test, 'teams', r.teams, 'spots', r.spots, 'finish_by', r.finish_by,
            'host', (select provider_id from auth.identities where user_id = r.commissioner_id and provider = 'discord' limit 1));
    end loop;
    return v_all;
end $$;

revoke all on function public.slow_draft_full(public.leagues), public.slow_draft_begun(public.leagues), public.slow_draft_waits(public.leagues), public.slow_drafts_wait(), public.slow_drafts_hurry_due(), public.slow_drafts_hurry_claim() from public, anon, authenticated;
grant execute on function public.slow_drafts_hurry_claim() to service_role;
notify pgrst, 'reload schema';
commit;
