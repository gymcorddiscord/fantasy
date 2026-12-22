-- Leagues that draft outside the site ("We draft ourselves") can be announced on Discord too.
--   * league_discord.draft_at: when that draft is, if the host said. Leagues that draft on the site keep using theirs.
--   * Their post comes down at that time, or when Week 1 locks if the host gave no time.
--   * discord_settings: where the live site posts, and switches for each site. To stop announcing on the live site:
--         update public.discord_settings set live_on = false;
--     The button goes away and the bot refuses new posts. Posts that are up stay, and still update or come down.
-- The bot's private channel is now the host's choice. That needs nothing here: the function just doesn't make one.

create table if not exists public.discord_settings (
    id              boolean primary key default true check (id), -- one row
    live_on         boolean not null default false,
    test_on         boolean not null default true,
    live_channel_id text,                                        -- the test site finds #fantasy-test by itself
    live_role_id    text,                                        -- role to ping on the live site. Null: no ping
    posts_per_day   int not null default 60                      -- for all hosts together, on each site
);
insert into public.discord_settings (id) values (true) on conflict do nothing;
alter table public.discord_settings enable row level security;
revoke all on public.discord_settings from anon, authenticated;
grant all on public.discord_settings to service_role;

-- For the site: is announcing switched on?
create or replace function public.discord_posting_on(p_test boolean)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce((select case when p_test then test_on else live_on and live_channel_id is not null end from public.discord_settings), false)
$function$;
revoke execute on function public.discord_posting_on(boolean) from public, anon;
grant execute on function public.discord_posting_on(boolean) to authenticated, service_role;

alter table public.league_discord add column if not exists draft_at timestamptz;

-- When a league stops being announced. Null: a draft on the site with no time set yet.
create or replace function public.discord_draft_time(p_league public.leagues, p_draft_at timestamptz)
returns timestamptz language sql stable set search_path to 'public', 'pg_temp' as $function$
    select case when p_league.draft_style in ('autodraft', 'live') then p_league.autodraft_start_at
                else coalesce(p_draft_at, public.lineup_lock_at(public.current_season(), 1)) end
$function$;

create or replace function public.discord_league_state(p_league bigint)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select jsonb_build_object(
        'league', to_jsonb(l) || jsonb_build_object('max_teams', coalesce(l.max_teams, 50)),
        'host_name', (select display_name from public.profiles where id = l.commissioner_id),
        'host_discord_id', (select provider_id from auth.identities where user_id = l.commissioner_id and provider = 'discord' limit 1),
        'seconds', coalesce((select seconds from public.live_drafts where league_id = l.id), 60),
        'teams', (select count(*) from public.league_members where league_id = l.id and is_playing),
        'people', coalesce((select jsonb_agg(distinct i.provider_id) from public.league_members m
                              join auth.identities i on i.user_id = m.user_id and i.provider = 'discord'
                             where m.league_id = l.id), '[]'),
        'draft_over', l.autodraft_completed_at is not null or coalesce(public.discord_draft_time(l, d.draft_at) <= now(), true),
        'live_channel_id', (select live_channel_id from public.discord_settings),
        'live_role_id', (select live_role_id from public.discord_settings),
        'discord', to_jsonb(d))
      from public.leagues l left join public.league_discord d on d.league_id = l.id where l.id = p_league
$function$;

-- One more argument, with a default, so the function that's running now keeps working until it's replaced.
drop function if exists public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, int);
create or replace function public.discord_begin_post(
    p_league bigint, p_user uuid, p_test boolean, p_pitch text, p_time text, p_beginners boolean, p_max_teams int,
    p_draft_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_league public.leagues;
    v_row public.league_discord;
    v_teams int;
    v_on_site boolean;
    v_week1 timestamptz := public.lineup_lock_at(public.current_season(), 1);
begin
    if not public.discord_posting_on(p_test) then
        raise exception 'Announcing on Discord is switched off right now' using errcode = 'check_violation';
    end if;
    select * into v_league from public.leagues where id = p_league for no key update;
    if not found or v_league.commissioner_id is distinct from p_user then
        raise exception 'Only the league host can post this league' using errcode = 'check_violation';
    end if;
    v_on_site := v_league.draft_style in ('autodraft', 'live');
    if v_on_site and v_league.autodraft_completed_at is null and v_league.autodraft_start_at is null then
        raise exception 'Set a draft time in League settings first' using errcode = 'check_violation';
    elsif v_on_site and (v_league.autodraft_completed_at is not null or v_league.autodraft_start_at <= now()) then
        raise exception 'This league has already drafted' using errcode = 'check_violation';
    elsif not v_on_site and v_week1 <= now() then
        raise exception 'The season has started, so this league can''t be posted' using errcode = 'check_violation';
    elsif not v_on_site and p_draft_at <= now() then
        raise exception 'Pick a draft time that hasn''t passed' using errcode = 'check_violation';
    elsif not v_on_site and p_draft_at > v_week1 then
        raise exception 'Pick a draft time before Week 1 locks' using errcode = 'check_violation';
    end if;
    if length(btrim(coalesce(p_pitch, ''))) not between 1 and 500 then
        raise exception 'Write a pitch of up to 500 characters' using errcode = 'check_violation';
    end if;
    select count(*) into v_teams from public.league_members where league_id = p_league and is_playing;
    if p_max_teams is null or p_max_teams not between 2 and 50 then
        raise exception 'Pick between 2 and 50 teams' using errcode = 'check_violation';
    elsif p_max_teams <= v_teams then
        raise exception 'This league already has % teams. Raise the total to open more spots.', v_teams using errcode = 'check_violation';
    end if;

    select * into v_row from public.league_discord where league_id = p_league for update;
    if v_row.busy_since > now() - interval '1 minute' then
        raise exception 'Still working on the last change. Try again in a minute.' using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where host_id = p_user and test = p_test and at > now() - interval '1 day')
           >= (case when p_test then 20 else 3 end) then
        raise exception 'You''ve posted as many leagues as you can today. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where test = p_test and at > now() - interval '1 day')
           >= (select posts_per_day from public.discord_settings) then
        raise exception 'Lots of leagues were posted today, so posting is paused. Try again tomorrow.' using errcode = 'check_violation';
    end if;

    update public.leagues set max_teams = p_max_teams where id = p_league and max_teams is distinct from p_max_teams;
    insert into public.league_discord as d (league_id, test, pitch, time_commitment, beginners, draft_at, busy_since)
    values (p_league, p_test, btrim(p_pitch), p_time, coalesce(p_beginners, false), case when not v_on_site then p_draft_at end, now())
    on conflict (league_id) do update set
        test = case when d.post_message_id is null then excluded.test else d.test end,
        pitch = excluded.pitch, time_commitment = excluded.time_commitment, beginners = excluded.beginners,
        draft_at = excluded.draft_at, busy_since = now();
    return public.discord_league_state(p_league);
end
$function$;

create or replace function public.discord_overdue()
returns setof bigint language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select d.league_id from public.league_discord d join public.leagues l on l.id = d.league_id
     where d.post_message_id is not null
       and (l.autodraft_completed_at is not null or public.discord_draft_time(l, d.draft_at) <= now())
     limit 5
$function$;

revoke execute on function public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, int, timestamptz),
    public.discord_draft_time(public.leagues, timestamptz) from public, anon, authenticated;
grant execute on function public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, int, timestamptz),
    public.discord_draft_time(public.leagues, timestamptz) to service_role;
