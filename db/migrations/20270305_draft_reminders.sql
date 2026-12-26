-- The bot's reminder in a league's private Discord channel before its live draft, with a link to the draft list.
--   Announced on an earlier day (Eastern time) than the draft: 1 hour before. Announced the same day: 10 minutes before.
--   Announced when that time had already passed: no reminder, except that the 1-hour one falls back to 10 minutes.
-- Leagues without a private channel get none. A draft that moves gets a new reminder for its new time, and the old one is deleted.
-- Nothing calls the bot for this until 20270305_draft_reminders_schedule.sql runs.
-- Off switch: update public.discord_settings set draft_reminders_on = false;
begin;
set local lock_timeout = '3s';

alter table public.discord_settings add column draft_reminders_on boolean not null default true;

-- No column here is "not null": restoring a league from a copy made before this update fills them with nulls.
alter table public.league_discord
    add column draft_reminder_for timestamptz,        -- the draft time the last reminder was for
    add column draft_reminder_claimed_at timestamptz, -- when the bot last took on sending it
    add column draft_reminder_tries int default 0,
    add column draft_reminder_message_id text,        -- set once Discord took it
    add column draft_reminders_sent int default 0;

-- When a league's reminder is due, or null if it was announced too late for one.
create function public.draft_reminder_at(p_announced timestamptz, p_draft timestamptz)
returns timestamptz language sql immutable set search_path to 'public', 'pg_temp' as $function$
    select case
        when (p_announced at time zone 'America/New_York')::date < (p_draft at time zone 'America/New_York')::date
             and p_announced <= p_draft - interval '1 hour' then p_draft - interval '1 hour'
        when p_announced <= p_draft - interval '10 minutes' then p_draft - interval '10 minutes'
    end
$function$;

-- Leagues the bot has something to do for: a reminder to send, or one to delete because its draft moved or was called off.
-- If a try doesn't finish, the next one is 2 minutes later, 3 tries at most. A league gets 3 reminders at most, however often its draft moves.
create function public.draft_reminders_due()
returns table (league_id bigint, send boolean) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select x.league_id, x.send from (
        select d.league_id,
               d.draft_reminder_message_id is not null and d.draft_reminder_for > now()
                   and d.draft_reminder_for is distinct from l.autodraft_start_at
                   and d.draft_reminder_claimed_at <= now() - interval '1 minute' as stale,
               coalesce(l.draft_style = 'live'
                   and now() >= public.draft_reminder_at(d.posted_at, l.autodraft_start_at) and now() < l.autodraft_start_at
                   and coalesce(d.draft_reminders_sent, 0) < 3
                   and (d.draft_reminder_for is distinct from l.autodraft_start_at
                        or (d.draft_reminder_message_id is null and coalesce(d.draft_reminder_tries, 0) < 3
                            and d.draft_reminder_claimed_at <= now() - interval '2 minutes')), false) as send
          from public.league_discord d
          join public.leagues l on l.id = d.league_id
          join public.discord_settings s on case when d.test then s.test_on else s.live_on end and s.draft_reminders_on
         where d.channel_id is not null and l.autodraft_completed_at is null and not public.site_is_closed()
           and not exists (select 1 from public.live_drafts ld where ld.league_id = l.id and ld.phase <> 'lobby')
    ) x where x.stale or x.send
$function$;

-- Hands each of them to the bot once, so two runs at the same moment can't both post.
create function public.draft_reminders_claim()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    r record;
    v_all jsonb := '[]';
    v_row public.league_discord;
    v_draft timestamptz;
    v_name text;
    v_send boolean;
begin
    for r in select league_id from public.draft_reminders_due() limit 10 loop
        select * into v_row from public.league_discord where league_id = r.league_id for update skip locked;
        continue when not found;
        -- Another run may have taken it since the list was made.
        select send into v_send from public.draft_reminders_due() where league_id = r.league_id;
        continue when not found;
        select autodraft_start_at, name into v_draft, v_name from public.leagues where id = r.league_id;
        update public.league_discord set
            draft_reminder_claimed_at = now(),
            -- One that only has to be deleted stays on record until Discord has deleted it (draft_reminder_gone).
            draft_reminder_tries = case when not v_send then draft_reminder_tries when draft_reminder_for is distinct from v_draft then 1 else coalesce(draft_reminder_tries, 0) + 1 end,
            draft_reminder_for = case when v_send then v_draft else draft_reminder_for end,
            draft_reminder_message_id = case when not v_send then draft_reminder_message_id end
         where league_id = r.league_id;
        v_all := v_all || jsonb_build_object(
            'league_id', r.league_id, 'league_name', v_name, 'test', v_row.test, 'channel_id', v_row.channel_id, 'guild_id', v_row.guild_id,
            'draft_at', case when v_send then v_draft end, -- null: only delete the old one
            'sent_before', coalesce(v_row.draft_reminders_sent, 0),
            'old_message_id', v_row.draft_reminder_message_id,
            'people', case when v_send then public.discord_league_state(r.league_id)->'people' else '[]' end);
    end loop;
    return v_all;
end $function$;

create function public.draft_reminder_sent(p_league bigint, p_draft timestamptz, p_message text)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $function$
    update public.league_discord set draft_reminder_message_id = p_message, draft_reminders_sent = coalesce(draft_reminders_sent, 0) + 1
     where league_id = p_league and draft_reminder_for = p_draft and draft_reminder_message_id is null
$function$;

create function public.draft_reminder_gone(p_league bigint, p_message text)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $function$
    update public.league_discord set draft_reminder_message_id = null, draft_reminder_for = null, draft_reminder_tries = 0
     where league_id = p_league and draft_reminder_message_id = p_message
$function$;

revoke all on function public.draft_reminder_at(timestamptz, timestamptz), public.draft_reminders_due(), public.draft_reminders_claim(),
    public.draft_reminder_sent(bigint, timestamptz, text), public.draft_reminder_gone(bigint, text) from public, anon, authenticated;
grant execute on function public.draft_reminders_claim(), public.draft_reminder_sent(bigint, timestamptz, text), public.draft_reminder_gone(bigint, text) to service_role;
notify pgrst, 'reload schema';
commit;
