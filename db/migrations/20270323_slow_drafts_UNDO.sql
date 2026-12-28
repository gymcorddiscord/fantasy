-- Takes slow drafts out again: everything in 20270323_slow_drafts.sql and its schedule.
-- Put the old bot and site back first. It stops if a league still has a slow draft to come, because its host has to choose another way to draft. Finished ones become ordinary live drafts.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.leagues where slow_draft and autodraft_completed_at is null) then
        raise exception 'A league has a slow draft to come. Nothing was changed.';
    end if;
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

select cron.unschedule(jobid) from cron.job where jobname = 'gymcord-slow-draft-turns';

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

-- Each edit, the other way round, so later changes to these functions stay.
select pg_temp.edit('public.draft_reminders_claim()', $x$select autodraft_start_at, name, case when slow_draft then 'slow' else draft_style end into$x$,
    $x$select autodraft_start_at, name, draft_style into$x$);
select pg_temp.edit('public.draft_reminders_due()', $x$else public.autodraft_reminder_at(case when l.slow_draft then coalesce(d.posted_at, l.created_at) else d.posted_at end,$x$,
    $x$else public.autodraft_reminder_at(d.posted_at,$x$);
select pg_temp.edit('public.draft_reminders_due()', $x$case when l.draft_style = 'live' and l.slow_draft is not true then public.draft_reminder_at$x$,
    $x$case when l.draft_style = 'live' then public.draft_reminder_at$x$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $x$paused_ms = null, auto_paused = false, tx_id = null,
           slow = false, seconds = case when d.slow then 60 else d.seconds end, finish_by = null,
           told_n = null, told_undos = null, reminded_n = null, reminded_undos = null, tell_after = null,$x$,
    $x$paused_ms = null, auto_paused = false, tx_id = null,$x$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $x$s.autopick and s.missed < case when d.slow then 3 else 2 end$x$,
    $x$s.autopick and s.missed < 2$x$);
select pg_temp.edit('public.discord_league_state(bigint)', $b$'seconds', coalesce((select seconds from public.live_drafts where league_id = l.id), 60),
        'slow', case when l.slow_draft then (select jsonb_build_object('finish_by', f.t, 'seconds', public.slow_draft_seconds(s.t, f.t, l.roster_size * public.league_team_limit(l)))
                                               from (select coalesce(l.autodraft_start_at, now()) t) s, lateral (select public.slow_draft_finish(s.t) t) f) end,$b$,
$a$'seconds', coalesce((select seconds from public.live_drafts where league_id = l.id), 60),$a$);
select pg_temp.edit('public.process_live_drafts()', $new$    for r in select l.id as league_id from public.leagues l left join public.live_drafts x on x.league_id = l.id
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
    for r in select league_id from public.live_drafts where phase = 'live'$new$,
'    for r in select league_id from public.live_drafts where phase = ''live''');
select pg_temp.edit('public.log_league_rules()', '''draft_order'', ''slow_draft'', ''pool_limit''',
'''draft_order'', ''pool_limit''');
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $b$'seconds', case when l.slow_draft and coalesce(d.phase, 'lobby') = 'lobby'
                   then public.slow_draft_seconds(f.starts, public.slow_draft_finish(f.starts),
                            l.roster_size * (select count(*) from public.league_members m where m.league_id = l.id and m.is_playing)::int)
                   else coalesce(d.seconds, 60) end,
        'slow', case when coalesce(d.phase, 'lobby') = 'lobby' then l.slow_draft else d.slow end,
        'finish_by', case when l.slow_draft then floor(extract(epoch from coalesce(d.finish_by, public.slow_draft_finish(f.starts))) * 1000) end,$b$,
$a$'seconds', coalesce(d.seconds, 60),$a$);
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $b$      cross join lateral (select greatest(l.autodraft_start_at, clock_timestamp()) starts) f
      cross join lateral (select case when p_undos$b$,
'      cross join lateral (select case when p_undos');
select pg_temp.edit('public.live_draft_pause(bigint, boolean, integer, integer)', $new$        if d.slow then
            d.paused_ms := least(d.paused_ms, public.slow_draft_tune(p_league) * 1000);
        end if;
        perform public.live_draft_set_clock(p_league, d.paused_ms);$new$,
'        perform public.live_draft_set_clock(p_league, d.paused_ms);');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'autopick = live_draft_seats.missed + 1 >= case when d.slow then 3 else 2 end',
'autopick = live_draft_seats.missed + 1 >= 2');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'if d.slow is not true and public.live_draft_room_empty(p_league)',
'if public.live_draft_room_empty(p_league)');
select pg_temp.edit('public.live_draft_apply(bigint, bigint, boolean, boolean)', $new$            if d.slow and (d.n + 1) % cardinality(d.team_ids) = 0 then
                d.seconds := public.slow_draft_tune(p_league);
            end if;
            perform public.live_draft_set_clock(p_league, d.seconds * 1000);$new$,
'            perform public.live_draft_set_clock(p_league, d.seconds * 1000);');

-- live_draft_start gets its own code back from live_draft_begin, with the same edits the other way round.
do $do$
declare v text := pg_get_functiondef('public.live_draft_begin(bigint)'::regprocedure);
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
        t := edits[i * 2 - 1]; f := edits[i * 2];
        if length(v) - length(replace(v, f, '')) <> length(f) then
            raise exception 'live_draft_begin has changed. Check it, then update this file.';
        end if;
        v := replace(v, f, t);
    end loop;
    execute v;
end $do$;

drop function public.live_draft_begin(bigint);
drop function public.slow_draft_settings(bigint, boolean);
drop function public.slow_draft_turns_due();
drop function public.slow_draft_next_message(bigint);
drop function public.slow_draft_not_said(bigint, jsonb);
drop function public.slow_draft_person(bigint);
drop function public.discord_begin_channel(bigint, uuid, boolean);
drop function public.slow_draft_tune(bigint);
drop function public.slow_draft_finish(timestamptz);
drop function public.slow_draft_seconds(timestamptz, timestamptz, int);

alter table public.live_drafts drop constraint live_drafts_seconds_check;
alter table public.live_drafts
    drop column slow, drop column finish_by, drop column told_n, drop column told_undos,
    drop column reminded_n, drop column reminded_undos, drop column tell_after;
update public.live_drafts set seconds = 60 where seconds > 600;
alter table public.live_drafts add constraint live_drafts_seconds_check check (seconds between 15 and 600);
alter table public.leagues drop constraint leagues_slow_draft_is_live;
alter table public.leagues drop column slow_draft;
commit;
