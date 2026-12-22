-- League announcements on Discord, and a team limit for every league.
--   * leagues.max_teams: the host's limit. Empty means the site-wide limit of 50.
--   * league_discord: what the bot posted and made for a league. Only the bot's server function
--     (supabase/functions/discord-league) writes it; people in the league can read it.
--   * discord_*(): called by that function with the service key, never by a browser.

alter table public.leagues add column if not exists max_teams int;
alter table public.leagues drop constraint if exists leagues_max_teams_check;
alter table public.leagues add constraint leagues_max_teams_check check (max_teams between 2 and 50);

-- Nobody can take a spot past the limit, even when two people join at once.
create or replace function public.guard_league_max_teams()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_max int;
begin
    if not new.is_playing then return new; end if;
    if tg_op = 'UPDATE' and new.league_id = old.league_id and old.is_playing then return new; end if;
    select coalesce(max_teams, 50) into v_max from public.leagues where id = new.league_id for no key update;
    if (select count(*) from public.league_members
         where league_id = new.league_id and is_playing and id is distinct from new.id) >= v_max then
        raise exception 'This league is full' using errcode = 'check_violation';
    end if;
    return new;
end
$function$;
-- Runs last (triggers fire in name order), after is_playing has been settled.
drop trigger if exists zz_league_max_teams on public.league_members;
create trigger zz_league_max_teams before insert or update of league_id, is_playing on public.league_members
    for each row execute function public.guard_league_max_teams();

create table if not exists public.league_discord (
    league_id        bigint primary key references public.leagues(id) on delete cascade,
    status           text not null default 'posting' check (status in ('posting', 'open', 'closed')),
    test             boolean not null default false,  -- posted from the test site
    pitch            text not null default '',
    time_commitment  text not null default 'Normal' check (time_commitment in ('Low', 'Normal', 'High')),
    beginners        boolean not null default false,
    guild_id         text,
    post_channel_id  text,
    post_message_id  text,
    channel_id       text,                            -- the league's private channel
    given_access     text[] not null default '{}',    -- Discord ids the bot let into that channel
    busy_since       timestamptz,                     -- one run at a time per league
    posted_at        timestamptz
);
alter table public.league_discord enable row level security;
revoke all on public.league_discord from anon, authenticated;
grant select on public.league_discord to authenticated;
grant all on public.league_discord to service_role;
drop policy if exists "People in the league can see its Discord details" on public.league_discord;
create policy "People in the league can see its Discord details" on public.league_discord for select to authenticated
    using (exists (select 1 from public.league_members m where m.league_id = league_discord.league_id and m.user_id = (select auth.uid())));

-- Every post pings a lot of people, so new ones are counted per host.
create table if not exists public.league_discord_posts (
    id        bigint generated always as identity primary key,
    host_id   uuid not null,
    league_id bigint not null,
    test      boolean not null,
    at        timestamptz not null default now()
);
create index if not exists league_discord_posts_host on public.league_discord_posts (host_id, at);
alter table public.league_discord_posts enable row level security;
revoke all on public.league_discord_posts from anon, authenticated;
grant all on public.league_discord_posts to service_role;

-- Everything the bot needs to know about a league.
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
        'draft_over', l.autodraft_completed_at is not null or l.autodraft_start_at is null or l.autodraft_start_at <= now(),
        'discord', (select to_jsonb(d) from public.league_discord d where d.league_id = l.id))
      from public.leagues l where l.id = p_league
$function$;

-- The host presses Post (or Save, for a post that's already up). Checks everything, then claims the league for this run.
create or replace function public.discord_begin_post(
    p_league bigint, p_user uuid, p_test boolean, p_pitch text, p_time text, p_beginners boolean, p_max_teams int)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_league public.leagues;
    v_row public.league_discord;
    v_teams int;
begin
    select * into v_league from public.leagues where id = p_league for no key update;
    if not found or v_league.commissioner_id is distinct from p_user then
        raise exception 'Only the league host can post this league' using errcode = 'check_violation';
    end if;
    if v_league.draft_style not in ('autodraft', 'live') then
        raise exception 'Only autodraft and live draft leagues can be posted here' using errcode = 'check_violation';
    end if;
    if v_league.autodraft_completed_at is not null or v_league.autodraft_start_at is null or v_league.autodraft_start_at <= now() then
        raise exception 'This league has already drafted' using errcode = 'check_violation';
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
       (select count(*) from public.league_discord_posts where host_id = p_user and test = p_test and at > now() - interval '1 day') >= 3 then
        raise exception 'You can post 3 times a day. Try again tomorrow.' using errcode = 'check_violation';
    end if;

    update public.leagues set max_teams = p_max_teams where id = p_league and max_teams is distinct from p_max_teams;
    insert into public.league_discord as d (league_id, test, pitch, time_commitment, beginners, busy_since)
    values (p_league, p_test, btrim(p_pitch), p_time, coalesce(p_beginners, false), now())
    on conflict (league_id) do update set
        test = case when d.post_message_id is null then excluded.test else d.test end,
        pitch = excluded.pitch, time_commitment = excluded.time_commitment, beginners = excluded.beginners, busy_since = now();
    return public.discord_league_state(p_league);
end
$function$;

-- Claims a league for an update after someone joins or leaves. Null: nothing to do, or another run has it.
create or replace function public.discord_begin_sync(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    update public.league_discord set busy_since = now()
     where league_id = p_league and (busy_since is null or busy_since <= now() - interval '1 minute')
       and (channel_id is not null or post_message_id is not null);
    if not found then return null; end if;
    return public.discord_league_state(p_league);
end
$function$;

-- Saves what the bot did. Only the keys that are sent change.
create or replace function public.discord_save(p_league bigint, p_patch jsonb, p_new_post boolean default false)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    update public.league_discord d set
        status          = coalesce(p_patch->>'status', d.status),
        guild_id        = case when p_patch ? 'guild_id' then p_patch->>'guild_id' else d.guild_id end,
        post_channel_id = case when p_patch ? 'post_channel_id' then p_patch->>'post_channel_id' else d.post_channel_id end,
        post_message_id = case when p_patch ? 'post_message_id' then p_patch->>'post_message_id' else d.post_message_id end,
        channel_id      = case when p_patch ? 'channel_id' then p_patch->>'channel_id' else d.channel_id end,
        given_access    = case when p_patch ? 'given_access' then array(select jsonb_array_elements_text(p_patch->'given_access')) else d.given_access end,
        busy_since      = case when p_patch ? 'busy' then null else d.busy_since end,
        posted_at       = case when p_new_post then now() else d.posted_at end
     where league_id = p_league;
    if p_new_post then
        insert into public.league_discord_posts (host_id, league_id, test)
        select l.commissioner_id, l.id, d.test from public.leagues l join public.league_discord d on d.league_id = l.id where l.id = p_league;
    end if;
end
$function$;

-- Posts still up for leagues whose draft time has passed. The function takes these down whenever it runs.
create or replace function public.discord_overdue()
returns setof bigint language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select d.league_id from public.league_discord d join public.leagues l on l.id = d.league_id
     where d.post_message_id is not null and (l.autodraft_completed_at is not null or l.autodraft_start_at <= now())
     limit 5
$function$;

revoke execute on function public.discord_league_state(bigint), public.discord_begin_sync(bigint), public.discord_overdue(),
    public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, int), public.discord_save(bigint, jsonb, boolean),
    public.guard_league_max_teams() from public, anon, authenticated;
grant execute on function public.discord_league_state(bigint), public.discord_begin_sync(bigint), public.discord_overdue(),
    public.discord_begin_post(bigint, uuid, boolean, text, text, boolean, int), public.discord_save(bigint, jsonb, boolean) to service_role;
