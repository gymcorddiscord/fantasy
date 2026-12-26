-- One more nudge in #fantasy (#fantasy-test for beta) when a posted league still has open spots and its draft is under 10 minutes away.
--   Only if it was announced more than 10 minutes ago. Once per draft time, and at most twice for a league.
--   The bot keeps the number of spots right, and deletes the message when the league fills up, or its draft starts or moves.
-- Needs the discord-league function that knows 'spots_left'. Nothing calls it until 20270307_spots_left_schedule.sql runs.
-- Off switch: update public.discord_settings set spots_left_on = false;
begin;
set local lock_timeout = '3s';

alter table public.discord_settings add column spots_left_on boolean not null default true;

-- No column here is "not null": restoring a league from a copy made before this update fills them with nulls.
alter table public.league_discord
    add column spots_for timestamptz,        -- the draft time the message is for. Null: there should be no message
    add column spots_claimed_at timestamptz, -- when the bot last took on sending it
    add column spots_tries int default 0,
    add column spots_sent int default 0,
    add column spots_message_id text;        -- set while the message is up

-- Leagues the bot has something to do for: a message to send, or one that has to change or go.
create function public.spots_left_due()
returns table (league_id bigint, draft_at timestamptz, send boolean) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select x.league_id, x.at, x.send from (
        select d.league_id, t.at,
               coalesce(o.open and s.spots_left_on and case when d.test then s.test_on else s.live_on end and not public.site_is_closed()
                   and now() >= t.at - interval '10 minutes' and d.posted_at <= now() - interval '10 minutes'
                   and case when d.spots_for is distinct from t.at then coalesce(d.spots_sent, 0) < 2
                            else d.spots_message_id is null and coalesce(d.spots_tries, 0) < 3 and d.spots_claimed_at <= now() - interval '2 minutes' end, false) as send,
               d.spots_message_id is not null and (not coalesce(o.open, false) or d.spots_for is distinct from t.at)
                   and d.spots_claimed_at between now() - interval '1 day' and now() - interval '1 minute' as stale
          from public.league_discord d
          join public.leagues l on l.id = d.league_id
          cross join public.discord_settings s
          cross join lateral (select case when l.draft_style in ('live', 'autodraft') then l.autodraft_start_at else d.draft_at end as at) t
          cross join lateral (select d.post_message_id is not null and l.autodraft_completed_at is null and t.at > now()
                   and not exists (select 1 from public.live_drafts ld where ld.league_id = l.id and ld.phase <> 'lobby')
                   and (select count(*) from public.league_members m where m.league_id = l.id and m.is_playing) < l.max_teams as open) o
         where d.post_message_id is not null or d.spots_message_id is not null
    ) x where x.send or x.stale
$function$;

-- Marks them and hands them to the bot, which then brings each league's post and message up to date.
create function public.spots_left_claim()
returns setof bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    r record;
begin
    for r in select league_id from public.spots_left_due() limit 5 loop
        perform 1 from public.league_discord where league_id = r.league_id for update skip locked;
        continue when not found;
        -- Another run may have taken it since the list was made.
        update public.league_discord d set
            spots_for = case when x.send then x.draft_at end,
            spots_claimed_at = case when x.send then now() else d.spots_claimed_at end,
            spots_tries = case when not x.send then d.spots_tries when d.spots_for is distinct from x.draft_at then 1 else coalesce(d.spots_tries, 0) + 1 end,
            spots_sent = coalesce(d.spots_sent, 0) + case when x.send and d.spots_for is distinct from x.draft_at then 1 else 0 end
          from public.spots_left_due() x
         where d.league_id = r.league_id and x.league_id = r.league_id;
        if found then return next r.league_id; end if;
    end loop;
end $function$;

-- What the bot did: the message it posted, or null when it's deleted. Then a new post starts over, within the same limits.
create function public.spots_left_saved(p_league bigint, p_message text)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $function$
    update public.league_discord set spots_message_id = p_message, spots_for = case when p_message is not null then spots_for end where league_id = p_league
$function$;

-- As before, and also while only the "spots left" message is still up, so one that couldn't be deleted is tried again.
create or replace function public.discord_begin_sync(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    update public.league_discord set busy_since = now()
     where league_id = p_league and (busy_since is null or busy_since <= now() - interval '1 minute')
       and (channel_id is not null or post_message_id is not null or spots_message_id is not null);
    if not found then return null; end if;
    return public.discord_league_state(p_league);
end
$function$;

revoke all on function public.spots_left_due(), public.spots_left_claim(), public.spots_left_saved(bigint, text) from public, anon, authenticated;
grant execute on function public.spots_left_claim(), public.spots_left_saved(bigint, text) to service_role;
commit;
