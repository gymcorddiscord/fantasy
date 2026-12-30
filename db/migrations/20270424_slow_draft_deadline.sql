-- Slow drafts, part 2 of 20270418_slow_draft_time.sql.
--   * The host can set the time for each pick, before the draft and while it runs: slow_draft_time().
--     A turn that's running gets longer if the new time is longer, and never gets shorter.
--   * A slow draft is over at finish_by. A turn ends there at the latest, and then the site picks the rest from the draft lists.
--   * The bot says how quickly picks have to go to finish in time: once a day, every 6 hours on the last day, and after the host
--     changes the time. Nobody is mentioned. It's off until discord_settings.slow_pace_on is true, because an older bot
--     doesn't know this kind of message. Turn it on after the bot is up, and forget changes nobody was told about by then:
--       update public.live_drafts set time_changed_at = null; update public.discord_settings set slow_pace_on = true;
--     It's also the off switch.
-- Slow drafts may be running, an ordinary live draft may not. Undo: 20270424_slow_draft_deadline_UNDO.sql.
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

alter table public.live_drafts
    add column if not exists pace_at timestamptz,            -- the last time the bot said how quickly picks have to go
    add column if not exists time_changed_at timestamptz;    -- the host changed the time, and the bot hasn't said so yet
alter table public.discord_settings add column if not exists slow_pace_on boolean not null default false;

-- ---------- The deadline ----------

select pg_temp.edit('public.live_draft_set_clock(bigint, integer)', $a$turn_ends_at = clock_timestamp() + p_ms * interval '1 millisecond',$a$,
    $b$turn_ends_at = least(clock_timestamp() + p_ms * interval '1 millisecond', case when d.slow then greatest(d.finish_by, clock_timestamp()) end),$b$);
select pg_temp.edit('public.live_draft_set_clock(bigint, integer)', $a$auto_at = clock_timestamp() + case
               when (select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n))
               then least(p_ms, 3000) else p_ms end * interval '1 millisecond'$a$,
    $b$auto_at = least(clock_timestamp() + case
               when (select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n))
               then least(p_ms, 3000) else p_ms end * interval '1 millisecond', case when d.slow then greatest(d.finish_by, clock_timestamp()) end)$b$);
-- Past the deadline nobody is watching the wheel turn, so there's no pause for it.
select pg_temp.edit('public.live_draft_autopick(bigint)', 'if v_spin.gymnast_id is not null or v_theme then',
    'if (v_spin.gymnast_id is not null or v_theme) and coalesce(d.finish_by > clock_timestamp(), true) then');

-- Every slow draft of the season ends at the same moment. The site picks for 20 seconds at most, then goes on a minute later.
select pg_temp.edit('public.process_live_drafts()', '            for i in 1 .. 100 loop', '            for i in 1 .. 100 loop
                exit when clock_timestamp() > now() + interval ''20 seconds'';');
-- Ordinary live drafts go first.
select pg_temp.edit('public.process_live_drafts()', 'auto_at < clock_timestamp() - interval ''10 seconds'' loop', 'auto_at < clock_timestamp() - interval ''10 seconds'' order by slow is true, auto_at loop');

-- ---------- The host's own time ----------

select pg_temp.edit('public.live_draft_begin(bigint)', 'seconds = case when l.slow_draft then public.slow_draft_seconds(',
    'seconds = case when l.slow_draft and l.slow_seconds is not null then l.slow_seconds when l.slow_draft then public.slow_draft_seconds(');
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$'seconds', case when l.slow_draft and$a$,
    $b$'slow_seconds', case when l.slow_draft then l.slow_seconds end,
        'seconds', case when l.slow_draft and l.slow_seconds is not null and coalesce(d.phase, 'lobby') = 'lobby' then l.slow_seconds when l.slow_draft and$b$);
select pg_temp.edit('public.discord_league_state(bigint)', $a$'seconds', public.slow_draft_seconds(s.t, f.t, l.roster_size * public.league_team_limit(l))$a$,
    $b$'seconds', coalesce(l.slow_seconds, public.slow_draft_seconds(s.t, f.t, l.roster_size * public.league_team_limit(l)))$b$);
select pg_temp.edit('public.log_league_rules()', $a$'slow_draft', 'draft_wheel'$a$, $b$'slow_draft', 'slow_seconds', 'draft_wheel'$b$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'told_n = null, told_undos = null,', 'pace_at = null, time_changed_at = null, told_n = null, told_undos = null,');

-- Host: the time for each pick in a slow draft. Null: the site works it out.
create or replace function public.slow_draft_time(p_league bigint, p_seconds int)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    l public.leagues;
    v_more int;
begin
    d := public.live_draft_lock(p_league, true);
    select * into l from public.leagues where id = p_league;
    if l.slow_draft is not true or d.phase = 'done' then
        raise exception 'Only a slow draft that isn''t finished has this' using errcode = 'check_violation';
    end if;
    if p_seconds not between 600 and 43200 or p_seconds % 60 <> 0 then
        raise exception 'Each pick can take from 10 minutes to 12 hours' using errcode = 'check_violation';
    end if;
    if p_seconds is not distinct from l.slow_seconds then return public.live_draft_view(p_league, null, null); end if;
    update public.leagues set slow_seconds = p_seconds where id = p_league;
    if d.phase = 'live' then
        v_more := public.slow_draft_tune(p_league) - d.seconds;
        -- Whoever is up keeps the time they were given, and gets more if there's more now. Never past the deadline.
        -- They aren't reminded a second time, so changing the time over and over doesn't mention anyone.
        update public.live_drafts x
           set paused_ms = case when v_more > 0 and x.paused_ms is not null then greatest(x.paused_ms, least(x.paused_ms + v_more * 1000, x.seconds * 1000)) else x.paused_ms end,
               turn_ends_at = case when v_more > 0 and x.paused_ms is null then e.t else x.turn_ends_at end,
               auto_at = case when v_more > 0 and x.auto_at > x.turn_ends_at - interval '1 second' then e.t else x.auto_at end,
               time_changed_at = clock_timestamp()
          from (select least(greatest(d.turn_ends_at, least(d.turn_ends_at + v_more * interval '1 second', clock_timestamp() + (d.seconds + v_more) * interval '1 second')),
                             greatest(d.finish_by, d.turn_ends_at)) t) e
         where x.league_id = p_league;
    end if;
    return public.live_draft_view(p_league, null, null);
end $$;
revoke all on function public.slow_draft_time(bigint, int) from public, anon;
grant execute on function public.slow_draft_time(bigint, int) to authenticated;

-- ---------- The bot ----------

create or replace function public.slow_draft_turns_due()
returns table (league_id bigint, kind text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select x.league_id, case when x.phase = 'done' then 'done' when x.news then 'turn' when x.nudge then 'reminder' else 'pace' end
      from (select d.*, up.team,
                   (d.told_n, d.told_undos) is distinct from (d.n, d.undos)
                   -- Not after a pick the site made for them: then they need to hear that they're up again.
                   and not (coalesce(d.told_n < d.n and d.told_undos = d.undos, false)
                            and exists (select 1 from public.live_draft_picks p
                                         where p.league_id = d.league_id and p.n = d.n - 1 and not p.auto and not p.timed_out
                                           and p.league_member_id = up.team)) as news,
                   -- Halfway through the turn. A turn cut short by the deadline: in its last hour, or the reminder would come right behind the first message.
                   (d.reminded_n, d.reminded_undos) is distinct from (d.n, d.undos)
                   and d.turn_ends_at - now() <= least(d.seconds * interval '0.5 second', case when d.turn_ends_at >= d.finish_by then interval '1 hour' end) as nudge,
                   -- Two minutes after the host changed the time, so trying a few choices is one message. Then not again for an hour.
                   d.finish_by > now() and coalesce((select s.slow_pace_on from public.discord_settings s limit 1), false)
                   and (coalesce(d.time_changed_at <= now() - interval '2 minutes' and coalesce(d.pace_at, '-infinity') <= now() - interval '1 hour', false)
                        or now() - coalesce(d.pace_at, d.started_at) >= case when d.finish_by - now() <= interval '1 day' then interval '6 hours' else interval '1 day' end) as pace
              from public.live_drafts d, lateral (select case when d.phase = 'live' then public.live_draft_team(d, d.n) end as team) up where d.slow) x
      join public.league_discord c on c.league_id = x.league_id and c.channel_id is not null
     where coalesce(x.tell_after, '-infinity') <= now() and public.discord_posting_on(c.test)
       and (x.phase = 'done' and x.told_n is distinct from x.n and x.completed_at > now() - interval '1 day'
            or x.phase = 'live' and x.paused_ms is null and x.auto_at > now()
               -- The site is about to pick for a team on autopick. Whoever comes after gets the mention.
               and not coalesce((select s.autopick from public.live_draft_seats s where s.league_member_id = x.team), false)
               and (x.news or x.nudge or x.pace))
     order by x.auto_at nulls first
$$;

select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$'picks', case when v_kind = 'reminder' or$a$,
$b$'finish_by', d.finish_by, 'over_deadline', coalesce(d.phase = 'done' and d.completed_at >= d.finish_by, false),
        'pace', case when d.phase = 'live' then jsonb_build_object(
            'each', floor(extract(epoch from d.finish_by - now()) / greatest(v_total - d.n, 1))::int,
            'so_far', case when d.n > 0 then floor(extract(epoch from now() - d.started_at) / d.n)::int end,
            'changed', d.time_changed_at is not null, 'own', (select l.slow_seconds is not null from public.leagues l where l.id = p_league),
            'was_at', d.pace_at, 'was_changed_at', d.time_changed_at) end,
        'picks', case when v_kind in ('reminder', 'pace') or$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$    if v_kind = 'reminder' then$a$,
$b$    if v_kind = 'pace' then
        update public.live_drafts set pace_at = now(), time_changed_at = null where league_id = p_league;
    elsif v_kind = 'reminder' then$b$);

create or replace function public.slow_draft_not_said(p_league bigint, p_message jsonb)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts set
        tell_after = now() + interval '3 minutes',
        told_n = case when p_message->>'kind' in ('turn', 'done') and told_n = (p_message->>'n')::int then (p_message->>'told_n')::int else told_n end,
        told_undos = case when p_message->>'kind' in ('turn', 'done') and told_n = (p_message->>'n')::int then (p_message->>'told_undos')::int else told_undos end,
        reminded_n = case when p_message->>'kind' = 'reminder' and reminded_n = (p_message->>'n')::int then null else reminded_n end,
        pace_at = case when p_message->>'kind' = 'pace' then (p_message->'pace'->>'was_at')::timestamptz else pace_at end,
        time_changed_at = case when p_message->>'kind' = 'pace' then coalesce(time_changed_at, (p_message->'pace'->>'was_changed_at')::timestamptz) else time_changed_at end
     where league_id = p_league
$$;
commit;
