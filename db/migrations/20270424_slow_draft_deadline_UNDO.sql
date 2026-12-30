-- Undoes 20270424_slow_draft_deadline.sql. First: update public.discord_settings set slow_pace_on = false;
-- or the old bot mentions people by mistake. Then the site and the bot back, then this. A league keeps the time its host chose (20270418).
-- Slow drafts that are running go on, without the deadline and without the pace messages.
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
do $$ begin
    if exists (select 1 from public.discord_settings where slow_pace_on) then
        raise exception 'Turn off slow_pace_on first, and put the old bot back. Nothing was changed.';
    end if;
end $$;
select pg_temp.edit('public.process_live_drafts()', '            for i in 1 .. 100 loop
                exit when clock_timestamp() > now() + interval ''20 seconds'';', '            for i in 1 .. 100 loop');

select pg_temp.edit('public.process_live_drafts()', 'auto_at < clock_timestamp() - interval ''10 seconds'' order by slow is true, auto_at loop', 'auto_at < clock_timestamp() - interval ''10 seconds'' loop');
select pg_temp.edit('public.live_draft_set_clock(bigint, integer)', $b$turn_ends_at = least(clock_timestamp() + p_ms * interval '1 millisecond', case when d.slow then greatest(d.finish_by, clock_timestamp()) end),$b$, $a$turn_ends_at = clock_timestamp() + p_ms * interval '1 millisecond',$a$);
select pg_temp.edit('public.live_draft_set_clock(bigint, integer)', $b$auto_at = least(clock_timestamp() + case
               when (select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n))
               then least(p_ms, 3000) else p_ms end * interval '1 millisecond', case when d.slow then greatest(d.finish_by, clock_timestamp()) end)$b$, $a$auto_at = clock_timestamp() + case
               when (select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n))
               then least(p_ms, 3000) else p_ms end * interval '1 millisecond'$a$);
select pg_temp.edit('public.live_draft_autopick(bigint)', 'if (v_spin.gymnast_id is not null or v_theme) and coalesce(d.finish_by > clock_timestamp(), true) then', 'if v_spin.gymnast_id is not null or v_theme then');
select pg_temp.edit('public.live_draft_begin(bigint)', 'seconds = case when l.slow_draft and l.slow_seconds is not null then l.slow_seconds when l.slow_draft then public.slow_draft_seconds(', 'seconds = case when l.slow_draft then public.slow_draft_seconds(');
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $b$'slow_seconds', case when l.slow_draft then l.slow_seconds end,
        'seconds', case when l.slow_draft and l.slow_seconds is not null and coalesce(d.phase, 'lobby') = 'lobby' then l.slow_seconds when l.slow_draft and$b$, $a$'seconds', case when l.slow_draft and$a$);
select pg_temp.edit('public.discord_league_state(bigint)', $b$'seconds', coalesce(l.slow_seconds, public.slow_draft_seconds(s.t, f.t, l.roster_size * public.league_team_limit(l)))$b$, $a$'seconds', public.slow_draft_seconds(s.t, f.t, l.roster_size * public.league_team_limit(l))$a$);
select pg_temp.edit('public.log_league_rules()', $b$'slow_draft', 'slow_seconds', 'draft_wheel'$b$, $a$'slow_draft', 'draft_wheel'$a$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'pace_at = null, time_changed_at = null, told_n = null, told_undos = null,', 'told_n = null, told_undos = null,');
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$'finish_by', d.finish_by, 'over_deadline', coalesce(d.phase = 'done' and d.completed_at >= d.finish_by, false),
        'pace', case when d.phase = 'live' then jsonb_build_object(
            'each', floor(extract(epoch from d.finish_by - now()) / greatest(v_total - d.n, 1))::int,
            'so_far', case when d.n > 0 then floor(extract(epoch from now() - d.started_at) / d.n)::int end,
            'changed', d.time_changed_at is not null, 'own', (select l.slow_seconds is not null from public.leagues l where l.id = p_league),
            'was_at', d.pace_at, 'was_changed_at', d.time_changed_at) end,
        'picks', case when v_kind in ('reminder', 'pace') or$b$, $a$'picks', case when v_kind = 'reminder' or$a$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$    if v_kind = 'pace' then
        update public.live_drafts set pace_at = now(), time_changed_at = null where league_id = p_league;
    elsif v_kind = 'reminder' then$b$, $a$    if v_kind = 'reminder' then$a$);
create or replace function public.slow_draft_turns_due()
returns table (league_id bigint, kind text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select x.league_id, case when x.phase = 'done' then 'done' when x.news then 'turn' else 'reminder' end
      from (select d.*, up.team,
                   (d.told_n, d.told_undos) is distinct from (d.n, d.undos)
                   -- Not after a pick the site made for them: then they need to hear that they're up again.
                   and not (coalesce(d.told_n < d.n and d.told_undos = d.undos, false)
                            and exists (select 1 from public.live_draft_picks p
                                         where p.league_id = d.league_id and p.n = d.n - 1 and not p.auto and not p.timed_out
                                           and p.league_member_id = up.team)) as news
              from public.live_drafts d, lateral (select case when d.phase = 'live' then public.live_draft_team(d, d.n) end as team) up where d.slow) x
      join public.league_discord c on c.league_id = x.league_id and c.channel_id is not null
     where coalesce(x.tell_after, '-infinity') <= now() and public.discord_posting_on(c.test)
       and (x.phase = 'done' and x.told_n is distinct from x.n and x.completed_at > now() - interval '1 day'
            or x.phase = 'live' and x.paused_ms is null and x.auto_at > now()
               -- The site is about to pick for a team on autopick. Whoever comes after gets the mention.
               and not coalesce((select s.autopick from public.live_draft_seats s where s.league_member_id = x.team), false)
               and (x.news
                    or (x.reminded_n, x.reminded_undos) is distinct from (x.n, x.undos)
                       and x.turn_ends_at - now() <= x.seconds * interval '0.5 second'))
     order by x.auto_at nulls first
$$;
create or replace function public.slow_draft_not_said(p_league bigint, p_message jsonb)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts set
        tell_after = now() + interval '3 minutes',
        told_n = case when p_message->>'kind' <> 'reminder' and told_n = (p_message->>'n')::int then (p_message->>'told_n')::int else told_n end,
        told_undos = case when p_message->>'kind' <> 'reminder' and told_n = (p_message->>'n')::int then (p_message->>'told_undos')::int else told_undos end,
        reminded_n = case when p_message->>'kind' = 'reminder' and reminded_n = (p_message->>'n')::int then null else reminded_n end
     where league_id = p_league
$$;
drop function if exists public.slow_draft_time(bigint, int);
alter table public.live_drafts drop column if exists pace_at, drop column if exists time_changed_at;
alter table public.discord_settings drop column if exists slow_pace_on;
commit;
