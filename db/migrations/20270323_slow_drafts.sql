-- Slow drafts: a live draft with turns that last hours instead of seconds. The bot mentions whoever is up on Discord.
--
--   * A slow draft is a live draft with leagues.slow_draft on, so everything that guards a live draft guards this too.
--   * The site works out the time for each pick: the time left until noon Eastern the day before the first week locks,
--     divided by the picks left. It's worked out again at the start of every round and after a pause, so quick picks give
--     everyone more time later and the draft always ends on time.
--   * The clock runs day and night, because players are in different time zones. Out of time, the site picks from the draft list.
--   * It starts by itself at the league's draft time, and never pauses because the draft page is empty.
--   * slow_draft_turns_due() and slow_draft_next_message() tell the bot what to say and when.
--
-- Run it while no live draft is running. Later migrations can run during a slow draft, so check
-- `phase = 'live' and paused_ms is null and not slow` in those.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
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

-- Null means no in both, so league copies from before this still restore.
alter table public.leagues
    add column if not exists slow_draft boolean default false;
alter table public.leagues drop constraint if exists leagues_slow_draft_is_live;
alter table public.leagues add constraint leagues_slow_draft_is_live check (not slow_draft or draft_style = 'live');
grant select (slow_draft) on public.leagues to anon, authenticated;

alter table public.live_drafts
    add column if not exists slow boolean default false,
    add column if not exists finish_by timestamptz,
    -- What the bot has said: the pick (and undo) it last announced and last gave a reminder for.
    add column if not exists told_n int,
    add column if not exists told_undos int,
    add column if not exists reminded_n int,
    add column if not exists reminded_undos int,
    add column if not exists tell_after timestamptz;                  -- wait until then after Discord refused a message
alter table public.live_drafts drop constraint if exists live_drafts_seconds_check;
alter table public.live_drafts add constraint live_drafts_seconds_check
    check (seconds between 15 and case when slow then 43200 else 600 end);

-- ---------- Time ----------

-- When a slow draft starting then has to be over: noon Eastern the day before the next week locks.
create or replace function public.slow_draft_finish(p_from timestamptz)
returns timestamptz language sql stable set search_path to 'public', 'pg_temp' as $$
    select min(f) from (select ((public.season_first_friday(public.current_season()) + w * 7 - 1) + time '12:00') at time zone 'America/New_York' as f
                          from generate_series(0, 30) w) x
     where f > p_from
$$;

-- Time for each pick, in whole minutes and never more than 12 hours. Under 600 means it doesn't fit.
-- The 2 extra minutes keep a draft that starts a moment late from turning "2 hours" into "1 hour 59 minutes".
create or replace function public.slow_draft_seconds(p_from timestamptz, p_to timestamptz, p_picks int)
returns int language sql stable set search_path to 'public', 'pg_temp' as $$
    select least(43200, greatest(0, floor((extract(epoch from p_to - p_from) + 120) / 60)::int / greatest(p_picks, 1) * 60))
$$;

-- Works the time out again from what's left. Returns it.
create or replace function public.slow_draft_tune(p_league bigint)
returns int language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts
       set seconds = greatest(60, public.slow_draft_seconds(clock_timestamp(), finish_by, cardinality(team_ids) * rounds - n))
     where league_id = p_league returning seconds
$$;

-- ---------- The draft ----------

-- A new round: work out the time for each pick again.
select pg_temp.edit('public.live_draft_apply(bigint, bigint, boolean, boolean)', '            perform public.live_draft_set_clock(p_league, d.seconds * 1000);',
$new$            if d.slow and (d.n + 1) % cardinality(d.team_ids) = 0 then
                d.seconds := public.slow_draft_tune(p_league);
            end if;
            perform public.live_draft_set_clock(p_league, d.seconds * 1000);$new$);

-- Nobody sits in a slow draft's room, so it doesn't pause when it's empty, and a third missed turn is what turns on autopick.
select pg_temp.edit('public.live_draft_autopick(bigint)', 'if public.live_draft_room_empty(p_league)', 'if d.slow is not true and public.live_draft_room_empty(p_league)');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'autopick = live_draft_seats.missed + 1 >= 2', 'autopick = live_draft_seats.missed + 1 >= case when d.slow then 3 else 2 end');

select pg_temp.edit('public.live_draft_pause(bigint, boolean, integer, integer)', '        perform public.live_draft_set_clock(p_league, d.paused_ms);',
$new$        if d.slow then
            d.paused_ms := least(d.paused_ms, public.slow_draft_tune(p_league) * 1000);
        end if;
        perform public.live_draft_set_clock(p_league, d.paused_ms);$new$);

-- Starting a draft, split in two: live_draft_start() checks it's the host, live_draft_begin() starts it. A slow draft's time also starts it.
do $do$
declare v text := pg_get_functiondef('public.live_draft_start(bigint)'::regprocedure);
declare f text; t text; i int;
declare edits text[] := array[
    'FUNCTION public.live_draft_start(', 'FUNCTION public.live_draft_begin(',
    'd := public.live_draft_lock(p_league, true);', $new$perform 1 from public.leagues where id = p_league for no key update;
    insert into public.live_drafts (league_id) values (p_league) on conflict do nothing;
    select * into d from public.live_drafts where league_id = p_league;$new$,
    '    v_tx := public.begin_roster_tx(', $new$    -- Nobody to take turns with, and the bot would only tag one person over and over.
    if cardinality(v_teams) < 2 and (select l.slow_draft from public.leagues l where l.id = p_league) then
        raise exception 'A slow draft needs at least two teams. To draft by yourself, make it a live draft.' using errcode = 'check_violation';
    end if;
    if (select l.slow_draft and public.slow_draft_seconds(clock_timestamp(), public.slow_draft_finish(clock_timestamp()),
                                                          cardinality(v_teams) * l.roster_size) < 600 from public.leagues l where l.id = p_league) then
        raise exception 'There isn''t enough time left for a slow draft. Each pick would get less than 10 minutes.' using errcode = 'check_violation';
    end if;
    v_tx := public.begin_roster_tx($new$,
    'tx_id = v_tx, started_at = now()', $new$tx_id = v_tx, started_at = now(),
           slow = l.slow_draft,
           finish_by = case when l.slow_draft then public.slow_draft_finish(clock_timestamp()) end,
           seconds = case when l.slow_draft then public.slow_draft_seconds(clock_timestamp(), public.slow_draft_finish(clock_timestamp()),
                                                                           cardinality(v_teams) * l.roster_size) else x.seconds end$new$,
    'perform public.live_draft_set_clock(p_league, d.seconds * 1000);', 'perform public.live_draft_set_clock(p_league, seconds * 1000) from public.live_drafts where league_id = p_league;'];
begin
    for i in 1 .. array_length(edits, 1) / 2 loop
        f := edits[i * 2 - 1]; t := edits[i * 2];
        if length(v) - length(replace(v, f, '')) <> length(f) then
            raise exception 'live_draft_start has changed. Check it, then update this file.';
        end if;
        v := replace(v, f, t);
    end loop;
    execute v;
end $do$;
revoke all on function public.live_draft_begin(bigint) from public, anon, authenticated;

create or replace function public.live_draft_start(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
begin
    perform public.live_draft_lock(p_league, true);
    return public.live_draft_begin(p_league);
end $function$;

-- The time for each pick before the draft is what it would be with the teams there are now.
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', '      cross join lateral (select case when p_undos',
$b$      cross join lateral (select greatest(l.autodraft_start_at, clock_timestamp()) starts) f
      cross join lateral (select case when p_undos$b$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$'seconds', coalesce(d.seconds, 60),$a$,
$b$'seconds', case when l.slow_draft and coalesce(d.phase, 'lobby') = 'lobby'
                   then public.slow_draft_seconds(f.starts, public.slow_draft_finish(f.starts),
                            l.roster_size * (select count(*) from public.league_members m where m.league_id = l.id and m.is_playing)::int)
                   else coalesce(d.seconds, 60) end,
        'slow', case when coalesce(d.phase, 'lobby') = 'lobby' then l.slow_draft else d.slow end,
        'finish_by', case when l.slow_draft then floor(extract(epoch from coalesce(d.finish_by, public.slow_draft_finish(f.starts))) * 1000) end,$b$);

-- Host, before the draft starts: slow or ordinary.
create or replace function public.slow_draft_settings(p_league bigint, p_slow boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then raise exception 'The draft has already started' using errcode = 'check_violation'; end if;
    update public.leagues set slow_draft = p_slow where id = p_league;
    return public.live_draft_view(p_league, null, null);
end $$;
revoke all on function public.slow_draft_settings(bigint, boolean) from public, anon;
grant execute on function public.slow_draft_settings(bigint, boolean) to authenticated;

select pg_temp.edit('public.log_league_rules()', '''draft_order'', ''pool_limit''', '''draft_order'', ''slow_draft'', ''pool_limit''');

-- A canceled slow draft starts over: the bot says so from the first turn, and the time for each pick is worked out again.
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $x$s.autopick and s.missed < 2$x$,
    $x$s.autopick and s.missed < case when d.slow then 3 else 2 end$x$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $x$paused_ms = null, auto_paused = false, tx_id = null,$x$,
    $x$paused_ms = null, auto_paused = false, tx_id = null,
           slow = false, seconds = case when d.slow then 60 else d.seconds end, finish_by = null,
           told_n = null, told_undos = null, reminded_n = null, reminded_undos = null, tell_after = null,$x$);

-- Slow drafts start by themselves. One that can't start yet (a side to settle, not enough time) is tried again a minute later.
select pg_temp.edit('public.process_live_drafts()', '    for r in select league_id from public.live_drafts where phase = ''live''',
$new$    for r in select l.id as league_id from public.leagues l left join public.live_drafts x on x.league_id = l.id
              where l.slow_draft and l.autodraft_completed_at is null and l.autodraft_start_at <= clock_timestamp() and coalesce(x.phase, 'lobby') = 'lobby'
                and (select count(*) from public.league_members m where m.league_id = l.id and m.is_playing) >= 2 order by l.id loop
        begin
            -- The host may have moved it or made it a live draft while this waited for the league.
            perform 1 from public.leagues where id = r.league_id for no key update;
            if exists (select 1 from public.leagues where id = r.league_id and slow_draft and autodraft_start_at <= clock_timestamp()) then
                perform public.live_draft_begin(r.league_id);
            end if;
        exception when others then
            null;  -- the draft page tells the host why
        end;
    end loop;
    -- Closing the site pauses every draft. Nobody waits in a slow draft's room to tap Resume, so it goes on by itself once the site is open.
    for r in select league_id from public.live_drafts where slow and phase = 'live' and paused_ms is not null and auto_paused order by league_id loop
        begin
            perform 1 from public.leagues where id = r.league_id for no key update;
            -- The bot reminds whoever is up again, because the time it gave them has changed.
            update public.live_drafts set auto_paused = false, reminded_n = null
             where league_id = r.league_id and phase = 'live' and paused_ms is not null and auto_paused returning * into d;
            if found then
                perform public.live_draft_set_clock(r.league_id, least(d.paused_ms, public.slow_draft_tune(r.league_id) * 1000));
            end if;
        exception when others then
            raise warning 'Slow draft % did not resume: %', r.league_id, sqlerrm;
        end;
    end loop;
    for r in select league_id from public.live_drafts where phase = 'live'$new$);

-- ---------- The bot ----------

-- The reminder before the draft comes when an autodraft's does, a day ahead if it can: nobody has to be online, only to have a draft list.
-- A slow draft has a channel even if it was never posted, so then it counts from when the league was made.
select pg_temp.edit('public.draft_reminders_due()', $x$case when l.draft_style = 'live' then public.draft_reminder_at$x$,
    $x$case when l.draft_style = 'live' and l.slow_draft is not true then public.draft_reminder_at$x$);
select pg_temp.edit('public.draft_reminders_due()', $x$else public.autodraft_reminder_at(d.posted_at,$x$,
    $x$else public.autodraft_reminder_at(case when l.slow_draft then coalesce(d.posted_at, l.created_at) else d.posted_at end,$x$);
select pg_temp.edit('public.draft_reminders_claim()', $x$select autodraft_start_at, name, draft_style into$x$,
    $x$select autodraft_start_at, name, case when slow_draft then 'slow' else draft_style end into$x$);

select pg_temp.edit('public.discord_league_state(bigint)', $a$'seconds', coalesce((select seconds from public.live_drafts where league_id = l.id), 60),$a$,
$b$'seconds', coalesce((select seconds from public.live_drafts where league_id = l.id), 60),
        'slow', case when l.slow_draft then (select jsonb_build_object('finish_by', f.t, 'seconds', public.slow_draft_seconds(s.t, f.t, l.roster_size * public.league_team_limit(l)))
                                               from (select coalesce(l.autodraft_start_at, now()) t) s, lateral (select public.slow_draft_finish(s.t) t) f) end,$b$);

-- A slow draft needs a channel to mention people in, whether or not the host posts the league. Claims the league for this run.
create or replace function public.discord_begin_channel(p_league bigint, p_user uuid, p_test boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_league public.leagues;
    v_row public.league_discord;
begin
    if not public.discord_posting_on(p_test) then
        raise exception 'The bot is switched off right now' using errcode = 'check_violation';
    end if;
    select * into v_league from public.leagues where id = p_league for no key update;
    if not found or v_league.commissioner_id is distinct from p_user then
        raise exception 'Only the league host can do that' using errcode = 'check_violation';
    end if;
    if not v_league.slow_draft or v_league.autodraft_completed_at is not null then
        raise exception 'Only a league with a slow draft to come needs this' using errcode = 'check_violation';
    end if;
    select * into v_row from public.league_discord where league_id = p_league for update;
    if v_row.busy_since > now() - interval '1 minute' then
        raise exception 'Still working on the last change. Try again in a minute.' using errcode = 'check_violation';
    end if;
    -- The same daily limit as posting a league.
    if v_row.channel_id is null then perform public.claim_league_channel(p_league, p_user); end if;
    insert into public.league_discord as d (league_id, status, test, busy_since) values (p_league, 'closed', p_test, now())
    on conflict (league_id) do update set busy_since = now();
    return public.discord_league_state(p_league);
end $$;

-- Slow drafts the bot has something to say about: a new turn, half of a turn gone, or the end.
create or replace function public.slow_draft_turns_due()
returns table (league_id bigint, kind text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select d.league_id,
           case when d.phase = 'done' then 'done' when (d.told_n, d.told_undos) is distinct from (d.n, d.undos) then 'turn' else 'reminder' end
      from public.live_drafts d join public.league_discord c on c.league_id = d.league_id and c.channel_id is not null
     where d.slow and coalesce(d.tell_after, '-infinity') <= now() and public.discord_posting_on(c.test)
       and (d.phase = 'done' and d.told_n is distinct from d.n and d.completed_at > now() - interval '1 day'
            or d.phase = 'live' and d.paused_ms is null and d.auto_at > now()
               -- The site is about to pick for a team on autopick. Whoever comes after gets the mention.
               and not coalesce((select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n)), false)
               and ((d.told_n, d.told_undos) is distinct from (d.n, d.undos)
                    or (d.reminded_n, d.reminded_undos) is distinct from (d.n, d.undos)
                       and d.turn_ends_at - now() <= d.seconds * interval '0.5 second'))
     order by d.auto_at nulls first
$$;

-- What to say next in one league, marked as said so two runs can't both say it. Null: nothing.
create or replace function public.slow_draft_next_message(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    v_kind text;
    v_total int;
    v_result jsonb;
begin
    select * into d from public.live_drafts where league_id = p_league for update;
    select x.kind into v_kind from public.slow_draft_turns_due() x where x.league_id = p_league;
    if v_kind is null then return null; end if;
    v_total := cardinality(d.team_ids) * d.rounds;
    select jsonb_build_object(
        'kind', v_kind, 'n', d.n, 'undos', d.undos, 'told_n', d.told_n, 'told_undos', d.told_undos,
        'total', v_total, 'teams', cardinality(d.team_ids), 'rounds', d.rounds,
        'seconds', d.seconds, 'ends_at', d.turn_ends_at, 'started', d.told_n is null,
        'undone', d.told_undos is not null and d.told_undos <> d.undos,
        'channel_id', c.channel_id, 'test', c.test,
        'up', public.slow_draft_person(public.live_draft_team(d, d.n)),
        'again', public.live_draft_team(d, d.n + 1) = public.live_draft_team(d, d.n),
        'has_list', exists (select 1 from public.draft_list_entries e where e.league_member_id = public.live_draft_team(d, d.n)
                               and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = e.gymnast_id)),
        -- Everything since the last message, so nobody has to open the site to see who went.
        'picks', case when v_kind = 'reminder' or d.told_undos is not null and d.told_undos <> d.undos then '[]' else
            coalesce((select jsonb_agg(jsonb_build_object('by', public.slow_draft_person(p.league_member_id), 'gymnast', g.first_name || ' ' || g.last_name, 'timed_out', p.timed_out, 'auto', p.auto,
                                                          'from_list', exists (select 1 from public.draft_list_entries e where e.league_member_id = p.league_member_id and e.gymnast_id = p.gymnast_id),
                                                          'away', p.timed_out and coalesce(s.autopick, false)) order by p.n)
                        from public.live_draft_picks p
                        join public.gymnasts g on g.id = p.gymnast_id
                        left join public.live_draft_seats s on s.league_member_id = p.league_member_id
                       where p.league_id = d.league_id and p.n >= coalesce(d.told_n, 0)), '[]') end)
      into v_result from public.league_discord c where c.league_id = p_league;
    if v_kind = 'reminder' then
        update public.live_drafts set reminded_n = n, reminded_undos = undos where league_id = p_league;
    else
        update public.live_drafts set told_n = n, told_undos = undos where league_id = p_league;
    end if;
    return v_result;
end $$;

-- Discord refused it: say it again in a few minutes, unless something newer has been said.
create or replace function public.slow_draft_not_said(p_league bigint, p_message jsonb)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts set
        tell_after = now() + interval '3 minutes',
        told_n = case when p_message->>'kind' <> 'reminder' and told_n = (p_message->>'n')::int then (p_message->>'told_n')::int else told_n end,
        told_undos = case when p_message->>'kind' <> 'reminder' and told_n = (p_message->>'n')::int then (p_message->>'told_undos')::int else told_undos end,
        reminded_n = case when p_message->>'kind' = 'reminder' and reminded_n = (p_message->>'n')::int then null else reminded_n end
     where league_id = p_league
$$;

-- A player, as the bot needs them. No Discord id: a test account.
create or replace function public.slow_draft_person(p_member bigint)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select jsonb_build_object('name', p.display_name, 'discord_id',
                              (select i.provider_id from auth.identities i where i.user_id = m.user_id and i.provider = 'discord' limit 1))
      from public.league_members m left join public.profiles p on p.id = m.user_id where m.id = p_member
$$;

do $$
declare f regprocedure;
begin
    for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace
              and proname in ('slow_draft_finish', 'slow_draft_seconds', 'slow_draft_tune', 'slow_draft_turns_due',
                              'slow_draft_next_message', 'slow_draft_not_said', 'slow_draft_person', 'discord_begin_channel') loop
        execute format('revoke all on function %s from public, anon, authenticated', f);
        execute format('grant execute on function %s to service_role', f);
    end loop;
end $$;
commit;
