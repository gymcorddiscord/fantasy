-- Spec mode (v0.3.280): the league host can make a link for watching their live draft.
--   * Anyone logged in as a Gymcord member can open it, in the league or not. They can only look.
--   * draft_watch() is everything they get. It never writes, makes a pick or counts as being in the draft room, and it
--     leaves out draft lists, who is here, who is on autopick and which picks the site made.
--   * It also says how long to wait before asking again (next_ms), so watching can be slowed down or stopped for everyone
--     without a new version of the site:
--       update public.draft_watch_settings set live_seconds = 20;   -- or: set is_on = false;
--   * live_draft_sync() is only for the people in the league now. Watchers have their own function.
-- Run it before the site. Undo: 20270402_draft_watch_UNDO.sql
begin;
set local lock_timeout = '3s'; -- gives up instead of making both sites wait. It can be run again.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;

-- Not in league_backups.tables(): a copy from before a link was turned off would bring it back. The host makes a new one instead.
create table public.draft_watch_links (
    league_id  bigint primary key references public.leagues(id) on delete cascade,
    code       text not null unique,
    created_at timestamptz not null default now()
);
create table public.draft_watch_settings (
    id              int primary key default 1 check (id = 1),
    is_on           boolean not null default true,
    live_seconds    int not null default 10 check (live_seconds between 3 and 3600),
    waiting_seconds int not null default 60 check (waiting_seconds between 3 and 3600),
    slow_seconds    int not null default 60 check (slow_seconds between 3 and 3600)
);
insert into public.draft_watch_settings default values;
alter table public.draft_watch_links enable row level security;
alter table public.draft_watch_settings enable row level security;
revoke all on public.draft_watch_links, public.draft_watch_settings from public, anon, authenticated;
grant all on public.draft_watch_links, public.draft_watch_settings to service_role;
create trigger site_closed_guard before insert or update or delete on public.draft_watch_links for each statement execute function public.site_closed_guard();
create trigger members_only_guard before insert or update or delete on public.draft_watch_links for each statement execute function public.members_only_guard();

-- For the league host: the code in the link, or null while there isn't one.
create function public.draft_watch_link(p_league bigint) returns text
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if auth.uid() is null or not public.may_read_leagues() or not public.is_commissioner(p_league) then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    return (select code from public.draft_watch_links where league_id = p_league);
end $function$;

-- Makes the link, or turns it off. The next link after that has a new code, so an old one never works again.
create function public.set_draft_watch_link(p_league bigint, p_on boolean) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_id text := replace(gen_random_uuid()::text, '-', '');
begin
    if auth.uid() is null or not public.may_read_leagues() or not public.is_commissioner(p_league) then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;
    if p_on is not true then
        delete from public.draft_watch_links where league_id = p_league;
        return null;
    end if;
    if not exists (select 1 from public.leagues where id = p_league and draft_style = 'live') then
        raise exception 'Spec links only work for live and slow drafts, and this league doesn''t have one' using errcode = 'check_violation';
    end if;
    -- The first and last 8 characters are all random: 64 bits, too many to guess.
    insert into public.draft_watch_links (league_id, code) values (p_league, left(v_id, 8) || right(v_id, 8)) on conflict (league_id) do nothing;
    return (select code from public.draft_watch_links where league_id = p_league);
end $function$;

-- What someone with the link sees. Null if the link doesn't work. p_have and p_undos are what they already have,
-- so only new picks come back. The league and its teams come along when the picks start from the first one.
create function public.draft_watch(p_code text, p_have int default null, p_undos int default null) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
    w public.draft_watch_settings;
    l public.leagues;
    d public.live_drafts;
    v_phase text;
    v_from int;
begin
    if auth.uid() is null or not public.may_read_leagues() then
        raise exception 'Gymcord Fantasy is only for members of the Gymcord Discord' using errcode = '42501';
    end if;
    select * into w from public.draft_watch_settings where id = 1;
    if w.is_on is not true then
        raise exception 'Watching drafts is turned off for now' using errcode = 'check_violation';
    end if;
    select x.* into l from public.draft_watch_links k join public.leagues x on x.id = k.league_id where k.code = p_code and x.draft_style = 'live';
    if l.id is null then return null; end if;
    select * into d from public.live_drafts where league_id = l.id;
    v_phase := coalesce(d.phase, 'lobby');
    v_from := case when p_have is null or p_have < 0 or p_have > coalesce(d.n, 0) or p_undos is distinct from coalesce(d.undos, 0) then 0 else p_have end;
    return jsonb_build_object(
        'now', floor(extract(epoch from clock_timestamp()) * 1000),
        'phase', v_phase,
        'start_at', case when v_phase = 'lobby' then floor(extract(epoch from l.autodraft_start_at) * 1000) end,
        'random', l.random_draft_order,
        'teams', case when v_phase = 'lobby'
                 then coalesce((select jsonb_agg(m.id order by coalesce(m.draft_position, 100000), m.id) from public.league_members m where m.league_id = l.id and m.is_playing), '[]')
                 else to_jsonb(d.team_ids) end,
        'order', case when v_phase = 'lobby' then coalesce(l.draft_order, 'snake') else d.turn_order end,
        'rounds', case when v_phase = 'lobby' then l.roster_size else d.rounds end,
        'seconds', coalesce(d.seconds, 60),
        'slow', case when v_phase = 'lobby' then l.slow_draft else d.slow end,
        'n', coalesce(d.n, 0),
        'undos', coalesce(d.undos, 0),
        -- The whole turn. The site picks sooner for someone on autopick, and that isn't for watchers.
        'ends_at', floor(extract(epoch from d.turn_ends_at) * 1000),
        'paused_ms', d.paused_ms,
        'from', v_from,
        'picks', coalesce((select jsonb_agg(jsonb_build_array(p.league_member_id, p.gymnast_id) order by p.n) from public.live_draft_picks p where p.league_id = l.id and p.n >= v_from), '[]'),
        'next_ms', 1000 * case when v_phase = 'done' then null
                               when v_phase = 'live' and d.slow then w.slow_seconds
                               when v_phase = 'live' or abs(extract(epoch from l.autodraft_start_at - clock_timestamp())) < 900 then w.live_seconds
                               else w.waiting_seconds end)
        || case when v_from > 0 then '{}' else jsonb_build_object(
            'league', jsonb_build_object('name', l.name, 'format', l.format, 'side_names', l.side_names, 'pool_limit', l.pool_limit, 'hard_mode', l.hard_mode,
                                         'up_count', l.up_count, 'count_score', l.count_score),
            -- Someone with a team in this league gets their own draft room instead.
            'mine', (select m.id from public.league_members m where m.league_id = l.id and m.user_id = auth.uid() and m.is_playing),
            'people', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', p.display_name, 'color1', m.team_color_1, 'color2', m.team_color_2, 'group', m.group_no) order by m.id)
                                  from public.league_members m left join public.profiles p on p.id = m.user_id where m.league_id = l.id and m.is_playing), '[]')) end;
end $function$;

revoke all on function public.draft_watch_link(bigint), public.set_draft_watch_link(bigint, boolean), public.draft_watch(text, int, int) from public, anon, authenticated;
grant execute on function public.draft_watch_link(bigint), public.set_draft_watch_link(bigint, boolean), public.draft_watch(text, int, int) to authenticated;

-- The draft room is for the people in the league.
select pg_temp.edit('public.live_draft_sync(bigint, integer, integer, boolean)', '    -- One second of grace, so a tap at 0:00 still counts.',
$b$    if not exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid()) and not public.is_commissioner(p_league) then
        raise exception 'You''re not in this league' using errcode = '42501';
    end if;
    -- One second of grace, so a tap at 0:00 still counts.$b$);
-- Players can see that their draft can be watched. Only the host gets the link itself.
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$'random', l.random_draft_order,$a$,
$b$'random', l.random_draft_order,
        'watch', exists (select 1 from public.draft_watch_links k where k.league_id = l.id),$b$);
notify pgrst, 'reload schema';
commit;
