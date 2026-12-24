-- The bot's weekly reminder in #fantasy: Thursday 6 PM Eastern, 15 hours before lineups lock.
-- From Week 1 (Thursday, Jan 7, 2027) to the last week with meets. The bot adds the Lineup Reminders role.
-- If the site is closed or Discord is down at 6 PM, it goes out later that evening. After midnight Eastern that week is skipped.
-- Off switch: update public.discord_settings set reminders_on = false;
set local lock_timeout = '3s';

alter table public.discord_settings
    add column reminders_on boolean not null default true,
    -- For trying it out: set to true, then send the bot {"action":"remind_lineups"} by hand. It posts one in #fantasy-test on any day, and mentions the role for real, and this turns itself off.
    add column reminder_try boolean not null default false;

create table public.lineup_reminders (
    season_year int not null,
    week_number int not null,
    claimed_at  timestamptz not null default now(),
    tries       int not null default 1,
    sent_at     timestamptz, -- when Discord took it
    primary key (season_year, week_number)
);
alter table public.lineup_reminders enable row level security;
revoke all on public.lineup_reminders from public, anon, authenticated;

create function public.lineup_reminder_due()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select s.live_on and s.reminders_on and s.live_channel_id is not null
       and not public.site_is_closed()
       and now() >= w.lock_at - interval '15 hours' and now() < w.lock_at - interval '9 hours'
       and w.week <= coalesce((select max(week_number) from public.ncaa_meets where season_year = w.season), 12)
       and not exists (select 1 from public.lineup_reminders r where r.season_year = w.season and r.week_number = w.week
                         and (r.sent_at is not null or r.tries >= 3 or r.claimed_at > now() - interval '4 minutes'))
      from public.discord_settings s,
           (select public.current_season() as season, public.current_lineup_week() as week,
                   public.lineup_lock_at(public.current_season(), public.current_lineup_week()) as lock_at) w
$function$;

-- What to post now, or null. Claims the week first, so two runs at once can't post it twice.
-- If the bot stops before it says how it went, the week can be claimed again after 4 minutes, twice at most.
create function public.lineup_reminder_claim()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_season int := public.current_season();
    v_week int := public.current_lineup_week();
    v_test boolean := false;
begin
    update public.discord_settings set reminder_try = false where reminder_try;
    if found then
        -- A try never turns into a real post.
        if not (select test_on from public.discord_settings) then return null; end if;
        v_test := true;
    else
        if not coalesce(public.lineup_reminder_due(), false) then return null; end if;
        insert into public.lineup_reminders as r (season_year, week_number) values (v_season, v_week)
            on conflict (season_year, week_number) do update set claimed_at = now(), tries = r.tries + 1
            where r.sent_at is null and r.tries < 3 and r.claimed_at <= now() - interval '4 minutes';
        if not found then return null; end if;
    end if;
    return jsonb_build_object('season', v_season, 'week', v_week, 'lock_at', public.lineup_lock_at(v_season, v_week), 'test', v_test,
        'channel_id', case when not v_test then (select live_channel_id from public.discord_settings) end);
end $function$;

create function public.lineup_reminder_sent(p_season int, p_week int)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $function$
    update public.lineup_reminders set sent_at = now() where season_year = p_season and week_number = p_week
$function$;

-- Discord didn't take it, so the next run tries again.
create function public.lineup_reminder_not_sent(p_season int, p_week int)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $function$
    delete from public.lineup_reminders where season_year = p_season and week_number = p_week and sent_at is null
$function$;

revoke all on function public.lineup_reminder_due(), public.lineup_reminder_claim(), public.lineup_reminder_sent(int, int), public.lineup_reminder_not_sent(int, int) from public, anon, authenticated;
grant execute on function public.lineup_reminder_claim(), public.lineup_reminder_sent(int, int), public.lineup_reminder_not_sent(int, int) to service_role;
notify pgrst, 'reload schema';
