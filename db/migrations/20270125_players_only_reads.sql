-- 1. League data and player names are only for signed-in members. Gymnasts, schools, meets and scores stay readable by anyone.
-- 2. Posting a league can make a Discord channel, so it counts toward the same channel limit as asking for one:
--    3 leagues a day per host (site admins 20) and 20 a day in all, on both sites together.
-- Works before or after 20270121_league_details.sql, which shares league_discord_channels.
begin;
set local lock_timeout = '3s';

create or replace function public.may_read_leagues()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select auth.uid() is not null and not (public.membership_mode() = 'on' and public.is_outsider(auth.uid()))
$$;
revoke all on function public.may_read_leagues() from public;
grant execute on function public.may_read_leagues() to anon, authenticated, service_role;

do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'roster_gymnasts', 'league_scoring_periods', 'league_transactions', 'league_transaction_items', 'waiver_runs', 'lineup_selections'] loop
        -- In a subquery so it's worked out once per request, not once per row.
        execute format('create policy "Only signed-in members can read" on public.%I as restrictive for select to anon, authenticated using ((select public.may_read_leagues()))', t);
    end loop;
end $$;

create or replace view public.public_profiles as
    select id, display_name from public.profiles where current_user not in ('anon', 'authenticated') or (select public.may_read_leagues());
-- Team scores skip the rules on the tables, so they ask too. Only browsers are asked: waivers, standings and other
-- database functions run as the owner and read every league. team_week_scores reads from team_week_event_results.
do $do$
declare v text := rtrim(pg_get_viewdef('public.team_week_event_results'::regclass), E'; \n');
begin
    if v !~ '\) r$' then raise exception 'team_week_event_results has changed. Check it, then update this file.'; end if;
    execute 'create or replace view public.team_week_event_results as ' || v || $w$ where current_user not in ('anon', 'authenticated') or (select public.may_read_leagues())$w$;
end $do$;
-- Two functions read leagues as the owner, so they ask too. Waivers run on a schedule with nobody signed in, and still see everything.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('public.live_draft_sync(bigint, integer, integer, boolean)', $a$'Log in to join the draft' using errcode = '42501'; end if;$a$,
    $b$'Log in to join the draft' using errcode = '42501'; end if;
    if not public.may_read_leagues() then raise exception 'Gymcord Fantasy is only for members of the Gymcord Discord' using errcode = '42501'; end if;$b$);
select pg_temp.edit('public.waiver_base_order(bigint)', 'where m.is_playing and not public.team_is_removed(m.id)',
    'where m.is_playing and not public.team_is_removed(m.id) and (auth.uid() is null or (select public.may_read_leagues()))');
revoke execute on function public.waiver_base_order(bigint) from public, anon;
grant execute on function public.waiver_base_order(bigint) to authenticated, service_role;
revoke select on public.public_profiles, public.team_week_scores, public.team_week_event_results from anon;

create table if not exists public.league_discord_channels (
    league_id bigint primary key,
    host_id uuid not null,
    at timestamptz not null default now()
);
alter table public.league_discord_channels enable row level security;
revoke all on public.league_discord_channels from public, anon, authenticated;
grant all on public.league_discord_channels to service_role;

create function public.claim_league_channel(p_league bigint, p_user uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if exists (select 1 from public.league_discord_channels where league_id = p_league) then return; end if;
    perform pg_advisory_xact_lock(hashtext('discord_begin_channel')); -- one at a time, so requests sent together can't all pass
    delete from public.league_discord_channels where at < now() - interval '2 days';
    if (select count(*) from public.league_discord_channels where host_id = p_user and at > now() - interval '1 day')
           >= (case when public.is_admin(p_user) then 20 else 3 end) then
        raise exception 'You''ve put as many leagues on Discord as you can today. Try again tomorrow.' using errcode = 'check_violation';
    elsif (select count(*) from public.league_discord_channels where at > now() - interval '1 day' and not public.is_admin(host_id)) >= 20 then
        raise exception 'A lot of leagues went on Discord today, so the bot is taking a break. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    insert into public.league_discord_channels (league_id, host_id) values (p_league, p_user);
end $$;
revoke all on function public.claim_league_channel(bigint, uuid) from public, anon, authenticated;

do $$
declare
    f regprocedure := 'public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)';
    v text := pg_get_functiondef(f);
    a text := '    update public.leagues set max_teams = p_max_teams where';
begin
    if length(v) - length(replace(v, a, '')) <> length(a) then raise exception '% has changed. Check it, then update this file.', f; end if;
    execute replace(v, a, '    if v_row.channel_id is null and v_row.post_message_id is null then perform public.claim_league_channel(p_league, p_user); end if;' || chr(10) || a);
end $$;

notify pgrst, 'reload schema';
commit;
