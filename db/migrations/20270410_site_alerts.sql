-- Notices when something on the site breaks, so an alert can go out.
--   * check_site_health() looks every 5 minutes and saves one short answer.
--   * site_health() hands out that saved answer. Anyone may ask, so it holds no names, league numbers or error text.
--   * report_page_crash() keeps what broke when a page shows "This page didn't load". Not who it happened to.
-- Changes nothing for players or leagues. Works before and after the site update.
set local lock_timeout = '3s';

create table public.page_crashes (
    id       bigint generated always as identity primary key,
    day      date not null default (now() at time zone 'utc')::date,
    test     boolean not null,
    version  text not null,
    page     text not null,
    message  text not null,
    place    text not null default '',   -- file, line and column in the site's own code
    times    int not null default 1,
    first_at timestamptz not null default now(),
    last_at  timestamptz not null default now(),
    unique (day, test, version, page, message, place)
);
create table public.site_problems (
    code  text not null,
    item  text not null,   -- which job, league or meet. Never leaves the database.
    since timestamptz not null default now(),
    primary key (code, item)
);
create table public.site_health_answer (
    id         smallint primary key default 1 check (id = 1),
    checked_at timestamptz not null default '-infinity',
    problems   jsonb not null default '[]'
);
insert into public.site_health_answer default values;
alter table public.page_crashes enable row level security;
alter table public.site_problems enable row level security;
alter table public.site_health_answer enable row level security;
revoke all on public.page_crashes, public.site_problems, public.site_health_answer from public, anon, authenticated;

create function public.report_page_crash(p_page text, p_message text, p_version text, p_place text default '') returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_day date := (now() at time zone 'utc')::date;
    v_test boolean := coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test';
    -- The page ends up in an answer anyone can read, so it's one of ours or 'other', never what was sent. Invite codes stay out too.
    v_page text := split_part(lower(coalesce(p_page, '')), '?', 1);
    v_message text := left(coalesce(p_message, ''), 1000);
    v_version text := coalesce(substring(p_version from '^v[0-9.]{1,12}$'), '?');
    v_place text := coalesce(substring(p_place from '^[A-Za-z0-9_.-]{1,60}:[0-9]{1,7}:[0-9]{1,7}$'), '');
begin
    if auth.uid() is null or public.is_outsider(auth.uid()) then return; end if;
    v_page := coalesce(substring(v_page from '^/leagues?/[0-9]+/([a-z-]+)'), case when v_page ~ '^/leagues?/' then 'league' end,
                       substring(v_page from '^/public/([a-z-]+)'), substring(v_page from '^/([a-z-]+)'), 'start');
    if v_page <> all (array['start', 'league', 'draft', 'draft-results', 'lineups', 'leaderboard', 'trades', 'analytics', 'info', 'gymnasts', 'join', 'create',
                            'home', 'live-draft', 'admin', 'faq', 'why', 'updates', 'credits', 'feedback', 'add-to-phone', 'login']) then
        v_page := 'other';
    end if;
    -- An error can quote what's on the page, so anything in quotes, addresses and numbers are taken out.
    v_message := regexp_replace(v_message, '\S+@\S+|https?://\S+', '[...]', 'gi');
    v_message := regexp_replace(v_message, '"[^"]*"|“[^”]*”|`[^`]*`|''[^'']*''', '[...]', 'g');
    v_message := left(regexp_replace(regexp_replace(v_message, '[0-9]+', '#', 'g'), '\s+', ' ', 'g'), 200);
    update public.page_crashes set times = least(times + 1, 100000), last_at = now()
     where day = v_day and test = v_test and version = v_version and page = v_page and message = v_message and place = v_place;
    if found then return; end if;
    -- One at a time, so the daily limits hold.
    perform pg_advisory_xact_lock(hashtext('page_crashes'));
    -- Per page, so a flood on one page can't hide a crash on another.
    if (select count(*) from public.page_crashes where day = v_day and page = v_page) >= 20 then return; end if;
    insert into public.page_crashes (day, test, version, page, message, place) values (v_day, v_test, v_version, v_page, v_message, v_place)
    on conflict (day, test, version, page, message, place) do update set times = page_crashes.times + 1, last_at = now();
end $function$;

-- Everything that's wrong right now. `wait` is how long it has to stay wrong before it counts, because most hiccups fix themselves.
create function public.site_problems_now() returns table (code text, item text, wait interval)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_open boolean := not public.site_is_closed();
begin
    -- A timed job whose last run failed, with no good run in 15 minutes.
    return query
        select 'job_failing', j.jobname::text, interval '0'
          from (select r.jobid, max(r.runid) filter (where r.status = 'failed') as bad, max(r.runid) filter (where r.status = 'succeeded') as good,
                       max(r.start_time) filter (where r.status = 'succeeded') as good_at
                  from cron.job_run_details r group by r.jobid) x
          join cron.job j on j.jobid = x.jobid and j.active
         where x.bad > coalesce(x.good, 0) and coalesce(x.good_at, '-infinity') < now() - interval '15 minutes';

    -- Those two wait 6 minutes more, so the job gets a turn first when a site or a league has just reopened.
    -- The jobs carry on when one league fails, and still say they succeeded. So look at the work itself.
    if v_open then
        return query
            select 'autodraft_late', l.id::text, interval '6 minutes' from public.leagues l
             where l.draft_style = 'autodraft' and l.autodraft_completed_at is null
               and l.autodraft_start_at < now() - interval '15 minutes' and public.draft_waits_for(l.id) is null;
        return query
            select 'waivers_late', l.id::text, interval '6 minutes' from public.leagues l
             cross join lateral (select public.waiver_slot(l.waiver_process_day, now(), false) as at) s
             where l.trade_mode = 'waiver' and s.at < now() - interval '15 minutes' and s.at > now() - interval '3 days'
               and s.at >= public.waivers_open_at(l.id) and s.at >= l.waiver_schedule_set_at
               and not exists (select 1 from public.waiver_runs w where w.league_id = l.id and w.scheduled_for = s.at);
        return query
            select 'live_draft_stuck', d.league_id::text, interval '0' from public.live_drafts d
             where d.phase = 'live' and d.paused_ms is null and d.auto_at < now() - interval '5 minutes';
        return query
            select 'bot_late', x.kind || ':' || x.league_id, interval '10 minutes' from (
                select 'turn' as kind, t.league_id from public.slow_draft_turns_due() t
                union select 'post', o from public.discord_overdue() o
            ) x;
        return query
            select 'bot_late', 'reminder:' || d.league_id, interval '0' from public.league_discord d
             where d.draft_reminder_tries >= 3 and d.draft_reminder_message_id is null
               and d.draft_reminder_claimed_at between now() - interval '3 hours' and now() - interval '2 minutes';
        -- The Thursday lineup reminder, 20 minutes after it should have gone out.
        return query
            select 'bot_late', 'lineup reminder', interval '0'
              from public.discord_settings s,
                   (select public.current_season() as season, public.current_lineup_week() as week,
                           public.lineup_lock_at(public.current_season(), public.current_lineup_week()) as lock_at) w
             where s.live_on and s.reminders_on and s.live_channel_id is not null
               and now() between w.lock_at - interval '14 hours 40 minutes' and w.lock_at - interval '9 hours'
               and w.week <= coalesce((select max(week_number) from public.ncaa_meets where season_year = w.season), 12)
               and not exists (select 1 from public.lineup_reminders r where r.season_year = w.season and r.week_number = w.week and r.sent_at is not null);
    end if;

    if (select s.enabled from public.rtn_sync_settings s where s.id = 1) then
        return query
            select 'scores_late', m.id::text, interval '0'
              from public.ncaa_meets m left join public.rtn_meet_sync x on x.meet_id = m.id
             where m.external_id like 'rtn:%' and not coalesce(x.done, false)
               and m.meet_date between (now() at time zone 'America/New_York')::date - 3 and (now() at time zone 'America/New_York')::date
               -- It keeps failing, or nobody ever asked for it.
               and (x.attempts >= 3 and (x.last_error is not null or x.last_http_status <> 200)
                    or coalesce(x.attempts, 0) = 0 and public.rtn_meet_due_at(m.meet_date, m.meet_time) < now() - interval '12 hours'
                       and m.meet_date >= (now() at time zone 'America/New_York')::date - 2);
    end if;

    if pg_database_size(current_database()) > 400 * 1024 * 1024 then
        return query select 'database_filling', 'size', interval '0';
    end if;
end $function$;

create function public.check_site_health() returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_found jsonb;
    v_all jsonb;
begin
    begin
        select coalesce(jsonb_agg(f), '[]') into v_found from public.site_problems_now() f;
    exception when others then
        raise warning 'site check failed: %', sqlerrm;
        v_found := '[{"code": "check_failing", "item": "check", "wait": "0"}]';
    end;
    delete from public.site_problems p
     where not exists (select 1 from jsonb_to_recordset(v_found) f(code text, item text) where f.code = p.code and f.item = p.item);
    insert into public.site_problems (code, item) select distinct f.code, f.item from jsonb_to_recordset(v_found) f(code text, item text) on conflict do nothing;

    select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'count', x.n, 'since', x.since) order by x.code), '[]') into v_all from (
        select p.code, count(distinct p.item) as n, min(p.since) as since
          from public.site_problems p join jsonb_to_recordset(v_found) f(code text, item text, wait interval) using (code, item)
         where p.since <= now() - f.wait group by p.code) x;
    -- Twice or more in a day. A page file that didn't download is usually someone's weak signal, so that takes 5. Players only, not the test site.
    v_all := v_all || coalesce((select jsonb_agg(jsonb_build_object('code', 'page_crash', 'page', x.page, 'count', x.n, 'since', x.since) order by x.page) from (
        select c.page, sum(c.times) as n, min(c.first_at) as since
          from (select *, message ~* 'imported module|importing a module|error loading' as download from public.page_crashes) c
         where not c.test and c.last_at > now() - interval '1 day' group by c.page
        having coalesce(sum(c.times) filter (where not c.download), 0) >= 2 or coalesce(sum(c.times) filter (where c.download), 0) >= 5) x), '[]');

    update public.site_health_answer set checked_at = now(), problems = v_all where id = 1;
    delete from public.page_crashes where last_at < now() - interval '30 days';
end $function$;

-- Only reads one saved row, so asking often costs next to nothing.
create function public.site_health() returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select jsonb_build_object('fresh', checked_at > now() - interval '15 minutes', 'closed', public.site_is_closed(), 'problems', problems)
      from public.site_health_answer where id = 1
$function$;

revoke all on function public.report_page_crash(text, text, text, text), public.site_problems_now(), public.check_site_health(), public.site_health() from public, anon, authenticated;
grant execute on function public.report_page_crash(text, text, text, text) to authenticated;
grant execute on function public.site_health() to anon, authenticated;
notify pgrst, 'reload schema';
