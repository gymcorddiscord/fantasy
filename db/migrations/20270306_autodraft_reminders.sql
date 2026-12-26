-- The bot's reminder before a draft now goes out for autodrafts too, under the same rules but earlier, so there's time to rank a whole team:
-- a day before. Announced later than that: 1 hour before, or 10 minutes before if even that has passed.
-- Deploy the discord-league function FIRST. The one before it would call an autodraft a live draft.
-- Undo: 20270306_autodraft_reminders_UNDO.sql
begin;
set local lock_timeout = '3s';

create function public.autodraft_reminder_at(p_announced timestamptz, p_draft timestamptz)
returns timestamptz language sql immutable set search_path to 'public', 'pg_temp' as $function$
    select p_draft - (case
        when p_announced <= p_draft - interval '24 hours' then interval '24 hours'
        when p_announced <= p_draft - interval '1 hour' then interval '1 hour'
        when p_announced <= p_draft - interval '10 minutes' then interval '10 minutes'
    end)
$function$;
revoke all on function public.autodraft_reminder_at(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.draft_reminders_due()
returns table (league_id bigint, send boolean) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select x.league_id, x.send from (
        select d.league_id,
               d.draft_reminder_message_id is not null and d.draft_reminder_for > now()
                   and d.draft_reminder_for is distinct from l.autodraft_start_at
                   and d.draft_reminder_claimed_at <= now() - interval '1 minute' as stale,
               coalesce(l.draft_style in ('live', 'autodraft')
                   and now() >= case when l.draft_style = 'live' then public.draft_reminder_at(d.posted_at, l.autodraft_start_at)
                                      else public.autodraft_reminder_at(d.posted_at, l.autodraft_start_at) end and now() < l.autodraft_start_at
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

create or replace function public.draft_reminders_claim()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    r record;
    v_all jsonb := '[]';
    v_row public.league_discord;
    v_draft timestamptz;
    v_name text;
    v_style text;
    v_send boolean;
begin
    for r in select league_id from public.draft_reminders_due() limit 10 loop
        select * into v_row from public.league_discord where league_id = r.league_id for update skip locked;
        continue when not found;
        -- Another run may have taken it since the list was made.
        select send into v_send from public.draft_reminders_due() where league_id = r.league_id;
        continue when not found;
        select autodraft_start_at, name, draft_style into v_draft, v_name, v_style from public.leagues where id = r.league_id;
        update public.league_discord set
            draft_reminder_claimed_at = now(),
            -- One that only has to be deleted stays on record until Discord has deleted it (draft_reminder_gone).
            draft_reminder_tries = case when not v_send then draft_reminder_tries when draft_reminder_for is distinct from v_draft then 1 else coalesce(draft_reminder_tries, 0) + 1 end,
            draft_reminder_for = case when v_send then v_draft else draft_reminder_for end,
            draft_reminder_message_id = case when not v_send then draft_reminder_message_id end
         where league_id = r.league_id;
        v_all := v_all || jsonb_build_object(
            'league_id', r.league_id, 'league_name', v_name, 'draft_style', v_style, 'test', v_row.test, 'channel_id', v_row.channel_id, 'guild_id', v_row.guild_id,
            'draft_at', case when v_send then v_draft end, -- null: only delete the old one
            'sent_before', coalesce(v_row.draft_reminders_sent, 0),
            'old_message_id', v_row.draft_reminder_message_id,
            'people', case when v_send then public.discord_league_state(r.league_id)->'people' else '[]' end);
    end loop;
    return v_all;
end $function$;
commit;
