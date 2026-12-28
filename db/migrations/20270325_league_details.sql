-- What a host says when they create a league, saved with it, so posting it on Discord later asks nothing again (v0.3.258).
-- Run it after 20270324_slow_draft_two_picks.sql. Undo: 20270325_league_details_UNDO.sql
--   * league_discord.answered: the host has said how much time the league takes and whether it's good for beginners.
--   * league_discord.draft_link: the league's Google Sheet. Only people in the league can read it.
--   * league_discord.already_drafted: the draft was over before the league was created.
--   * save_league_details(): the host's way to change those.
--   * The bot can make a private channel for any league, not only one with a slow draft. It counts toward the same 5 a day.
begin;
set local lock_timeout = '3s'; -- gives up instead of making both sites wait. It can be run again.

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.league_discord
    -- No "not null": league_backups.restore() fills in columns an older copy doesn't have with null.
    add column if not exists answered boolean default false,
    add column if not exists draft_link text,
    add column if not exists already_drafted boolean default false;
alter table public.league_discord drop constraint if exists league_discord_draft_link_check;
alter table public.league_discord add constraint league_discord_draft_link_check
    check (draft_link ~ '^https://docs\.google\.com/spreadsheets/(u/\d+/)?d/[A-Za-z0-9_-]+([/?#][^\s<>"]*)?$' and draft_link !~ '\.\.' and length(draft_link) <= 500);
update public.league_discord set answered = true where pitch <> '' and answered is not true;

-- Hosts change this table themselves now, so it waits like the others while the site is closed. The bot isn't signed in and always passes.
drop trigger if exists site_closed_guard on public.league_discord;
create trigger site_closed_guard before insert or update or delete on public.league_discord for each statement execute function public.site_closed_guard();

-- Changes only the keys that are sent. An empty draft_at or draft_link clears it.
create or replace function public.save_league_details(p_league bigint, p_patch jsonb, p_test boolean default false)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_league public.leagues;
begin
    select * into v_league from public.leagues where id = p_league for no key update;
    if not found or v_league.commissioner_id is distinct from auth.uid() then
        raise exception 'Only the league host can do that' using errcode = 'check_violation';
    end if;

    if length(btrim(coalesce(p_patch->>'pitch', ''))) > 500 then
        raise exception 'Describe your league in up to 500 characters' using errcode = 'check_violation';
    end if;
    if coalesce(p_patch->>'time_commitment', 'Normal') not in ('Low', 'Normal', 'High') then
        raise exception 'Pick a time commitment' using errcode = 'check_violation';
    end if;
    if v_league.draft_style in ('autodraft', 'live') and (p_patch->>'draft_link' <> '' or p_patch->>'draft_at' <> '' or (p_patch->>'already_drafted')::boolean) then
        raise exception 'This league drafts on Gymcord Fantasy' using errcode = 'check_violation';
    end if;
    if p_patch->>'draft_link' <> '' and (p_patch->>'draft_link' !~ '^https://docs\.google\.com/spreadsheets/(u/\d+/)?d/[A-Za-z0-9_-]+([/?#][^\s<>"]*)?$' or p_patch->>'draft_link' ~ '\.\.' or length(p_patch->>'draft_link') > 500) then
        raise exception 'Paste a Google Sheets link' using errcode = 'check_violation';
    end if;

    if p_patch->>'draft_at' <> '' and ((p_patch->>'draft_at')::timestamptz <= public.app_now() or (p_patch->>'draft_at')::timestamptz > public.lineup_lock_at(public.current_season(), 1)) then
        raise exception 'Pick a draft time before Week 1 locks' using errcode = 'check_violation';
    end if;

    insert into public.league_discord (league_id, status, test) values (p_league, 'closed', p_test) on conflict (league_id) do nothing;
    update public.league_discord d set
        pitch           = case when p_patch ? 'pitch' then btrim(coalesce(p_patch->>'pitch', '')) else d.pitch end,
        time_commitment = coalesce(p_patch->>'time_commitment', d.time_commitment),
        beginners       = coalesce((p_patch->>'beginners')::boolean, d.beginners),
        answered        = coalesce(d.answered, false) or p_patch ? 'time_commitment',
        draft_at        = case when p_patch ? 'draft_at' then nullif(p_patch->>'draft_at', '')::timestamptz else d.draft_at end,
        draft_link      = case when p_patch ? 'draft_link' then nullif(p_patch->>'draft_link', '') else d.draft_link end,
        already_drafted = coalesce((p_patch->>'already_drafted')::boolean, d.already_drafted)
     where league_id = p_league;
end $$;
revoke all on function public.save_league_details(bigint, jsonb, boolean) from public, anon;
grant execute on function public.save_league_details(bigint, jsonb, boolean) to authenticated;

-- Describing the league is optional now, and a league that has drafted can't be posted.
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$    if length(btrim(coalesce(p_pitch, ''))) not between 1 and 500 then
        raise exception 'Write a pitch of up to 500 characters' using errcode = 'check_violation';$a$,
$b$    if exists (select 1 from public.league_discord where league_id = p_league and already_drafted) then
        raise exception 'This league has already drafted' using errcode = 'check_violation';
    end if;
    if length(btrim(coalesce(p_pitch, ''))) > 500 then
        raise exception 'Describe your league in up to 500 characters' using errcode = 'check_violation';$b$);
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$beginners, draft_at, busy_since)$a$, $b$beginners, draft_at, busy_since, answered)$b$);
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$btrim(p_pitch), p_time, coalesce(p_beginners, false), case when not v_on_site then p_draft_at end, now())$a$,
$b$btrim(coalesce(p_pitch, '')), p_time, coalesce(p_beginners, false), case when not v_on_site then p_draft_at end, now(), true)$b$);
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$        pitch = excluded.pitch,$a$, $b$        answered = true, pitch = excluded.pitch,$b$);

-- A private channel for a league that isn't posted: always for a slow draft, and when the host asks for one.
select pg_temp.edit('public.discord_begin_channel(bigint,uuid,boolean)',
$a$    if not v_league.slow_draft or v_league.autodraft_completed_at is not null then
        raise exception 'Only a league with a slow draft to come needs this' using errcode = 'check_violation';
    end if;
$a$, '');
-- Saving the details on one site and asking for the channel on the other doesn't mix them up.
select pg_temp.edit('public.discord_begin_channel(bigint,uuid,boolean)',
$a$do update set busy_since = now();$a$,
$b$do update set busy_since = now(),
        test = case when d.post_message_id is null and d.channel_id is null then excluded.test else d.test end;$b$);

notify pgrst, 'reload schema';
commit;
