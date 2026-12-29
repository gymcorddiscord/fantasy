-- Takes 20270325_league_details.sql out again. Put the old bot and site back first.
-- It deletes the sheet links and "already drafted" answers.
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

select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$        answered = true, pitch = excluded.pitch,$a$,
$b$        pitch = excluded.pitch,$b$);
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$btrim(coalesce(p_pitch, '')), p_time, coalesce(p_beginners, false), case when not v_on_site then p_draft_at end, now(), true)$a$,
$b$btrim(p_pitch), p_time, coalesce(p_beginners, false), case when not v_on_site then p_draft_at end, now())$b$);
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$beginners, draft_at, busy_since, answered)$a$,
$b$beginners, draft_at, busy_since)$b$);
select pg_temp.edit('public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)',
$a$    if exists (select 1 from public.league_discord where league_id = p_league and already_drafted) then
        raise exception 'This league has already drafted' using errcode = 'check_violation';
    end if;
    if length(btrim(coalesce(p_pitch, ''))) > 500 then
        raise exception 'Describe your league in up to 500 characters' using errcode = 'check_violation';$a$,
$b$    if length(btrim(coalesce(p_pitch, ''))) not between 1 and 500 then
        raise exception 'Write a pitch of up to 500 characters' using errcode = 'check_violation';$b$);

select pg_temp.edit('public.discord_begin_channel(bigint,uuid,boolean)',
$a$do update set busy_since = now(),
        test = case when d.post_message_id is null and d.channel_id is null then excluded.test else d.test end;$a$,
$b$do update set busy_since = now();$b$);
select pg_temp.edit('public.discord_begin_channel(bigint,uuid,boolean)',
$a$    select * into v_row from public.league_discord where league_id = p_league for update;$a$,
$b$    if not v_league.slow_draft or v_league.autodraft_completed_at is not null then
        raise exception 'Only a league with a slow draft to come needs this' using errcode = 'check_violation';
    end if;
    select * into v_row from public.league_discord where league_id = p_league for update;$b$);

drop trigger if exists site_closed_guard on public.league_discord;
drop function if exists public.save_league_details(bigint, jsonb, boolean);
alter table public.league_discord drop constraint if exists league_discord_draft_link_check,
    drop column if exists answered, drop column if exists draft_link, drop column if exists already_drafted;

notify pgrst, 'reload schema';
commit;
