-- The league host can limit who's in the draft pool: only freshmen, or only one conference.
-- leagues.pool_limit is null (everyone, as before), 'freshmen', or 'conference:SEC'. Existing leagues don't change.
-- Draft lists can still hold anyone. The drafts skip whoever isn't in the pool.
begin;

alter table public.leagues add column if not exists pool_limit text;
-- Browsers read leagues column by column (the invite code is hidden), so each new column needs its own grant.
grant select (pool_limit) on public.leagues to anon, authenticated;
grant insert (pool_limit) on public.leagues to authenticated;

-- The rule itself. Everything else asks this.
create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $function$
    select g.id from public.gymnasts g left join public.ncaa_teams t on t.id = g.ncaa_team_id
     where p_limit is null
        -- A redshirt counts with her class, like the class filter on the site.
        or (p_limit = 'freshmen' and g.class_year ~* '^(R-)?FR$')
        or 'conference:' || t.conference = p_limit
$function$;

create or replace function public.fits_pool(p_limit text, p_gymnast bigint)
returns boolean language sql stable as $function$
    select p_limit is null or exists (select 1 from public.pool_gymnasts(p_limit) p where p.id = p_gymnast)
$function$;

create or replace function public.in_league_pool(p_league bigint, p_gymnast bigint)
returns boolean language sql stable as $function$
    select public.fits_pool((select l.pool_limit from public.leagues l where l.id = p_league), p_gymnast)
$function$;

create or replace function public.pool_size(p_limit text)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select count(*)::int from public.gymnasts g where g.active and g.id in (select p.id from public.pool_gymnasts(p_limit) p)
$function$;

-- How many teams a league has room for: the host's limit (50 if there's none), or fewer when the draft pool is too small to fill that many.
create or replace function public.league_team_limit(l public.leagues)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when l.pool_limit is null then coalesce(l.max_teams, 50)
                else least(coalesce(l.max_teams, 50), public.pool_size(l.pool_limit) / l.roster_size) end
$function$;

-- The limit has to be a real one, leave enough gymnasts for the teams, and stay put once the draft starts.
create or replace function public.guard_pool_limit()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_changed boolean := tg_op = 'INSERT' or new.pool_limit is distinct from old.pool_limit;
    v_teams int;
    v_size int;
    v_name text;
begin
    if v_changed and tg_op = 'UPDATE' then
        if new.draft_style in ('autodraft', 'live') then
            if new.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = new.id and phase <> 'lobby') then
                raise exception 'The draft has started, so the draft pool can''t change' using errcode = 'check_violation';
            end if;
        elsif public.rosters_locked() then
            raise exception 'Week 1 has locked, so the draft pool can''t change' using errcode = 'check_violation';
        end if;
        select g.first_name || ' ' || g.last_name into v_name
          from public.roster_gymnasts r join public.gymnasts g on g.id = r.gymnast_id
         where r.league_id = new.id and not public.fits_pool(new.pool_limit, g.id) order by r.id limit 1;
        if v_name is not null then
            raise exception '% is already on a team and isn''t in that draft pool', v_name using errcode = 'check_violation';
        end if;
    end if;
    if new.pool_limit is null or not (v_changed or new.roster_size <> old.roster_size) then
        return new;
    end if;
    v_size := public.pool_size(new.pool_limit);
    if new.pool_limit = 'conference:Independent' or v_size = 0 then
        raise exception 'Pick a conference from the list' using errcode = 'check_violation';
    end if;
    select greatest(2, count(*)) into v_teams from public.league_members where league_id = new.id and is_playing;
    if v_size < v_teams * new.roster_size then
        raise exception 'That draft pool has % gymnasts. % teams of % need %.', v_size, v_teams, new.roster_size, v_teams * new.roster_size using errcode = 'check_violation';
    end if;
    return new;
end $function$;

drop trigger if exists leagues_pool_limit on public.leagues;
create trigger leagues_pool_limit before insert or update of pool_limit, roster_size on public.leagues
    for each row execute function public.guard_pool_limit();

-- Nobody joins a team or goes in a claim from outside the pool. This covers both drafts, waivers, approved trades and the host's own moves.
create or replace function public.guard_league_pool()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_gymnast bigint := coalesce((to_jsonb(new) ->> 'gymnast_id')::bigint, (to_jsonb(new) ->> 'add_gymnast_id')::bigint);
    v_name text;
begin
    -- Saving a new roster order also comes through here as an insert.
    if not public.in_league_pool(new.league_id, v_gymnast)
       and not exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = v_gymnast) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = v_gymnast;
        raise exception '% isn''t in this league''s draft pool', coalesce(v_name, 'That gymnast') using errcode = 'check_violation';
    end if;
    return new;
end $function$;

drop trigger if exists ac_league_pool on public.roster_gymnasts;
create trigger ac_league_pool before insert on public.roster_gymnasts for each row execute function public.guard_league_pool();
drop trigger if exists ac_league_pool on public.waiver_claims;
create trigger ac_league_pool before insert on public.waiver_claims for each row execute function public.guard_league_pool();

-- Replaces one piece of a function as it is now, and stops everything if that piece isn't there exactly once.
create or replace function pg_temp.pool_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

-- Autodraft and autopick: skip anyone on a draft list who isn't in the pool, and only fall back to someone who is.
-- Freshmen have no college averages to go by, so only in a freshmen league the best club all-around goes first.
-- Level 10 comes before Level 9, then anyone without a club all-around, in random order (ids go school by school).
-- These look at every gymnast on every pick, so the pool is read once per pick, and not at all without a limit.
select pg_temp.pool_edit(f, ' = g.id)', ' = g.id) and ((select pool_limit from public.leagues where id = p_league) is null or g.id in (select p.id from public.pool_gymnasts((select pool_limit from public.leagues where id = p_league)) p))'),
       pg_temp.pool_edit(f, 'g.season_average desc nulls last, g.id limit 1',
           'g.season_average desc nulls last, case when (select pool_limit from public.leagues where id = p_league) = ''freshmen'' then (select h.aa - case h.level when ''10'' then 0 else 100 end from public.gymnast_club_highs h where h.gymnast_id = g.id) end desc nulls last, case when (select pool_limit from public.leagues where id = p_league) = ''freshmen'' then random() end, g.id limit 1')
  from unnest(array['public.run_autodraft_internal(bigint)', 'public.live_draft_autopick(bigint)']::regprocedure[]) f;
select pg_temp.pool_edit('public.run_autodraft_internal(bigint)', ' = d.gymnast_id)', ' = d.gymnast_id) and public.in_league_pool(p_league, d.gymnast_id)');
select pg_temp.pool_edit('public.live_draft_autopick(bigint)', ' = e.gymnast_id)', ' = e.gymnast_id) and public.in_league_pool(p_league, e.gymnast_id)');

-- A live draft that would run out of gymnasts doesn't start.
select pg_temp.pool_edit('public.live_draft_start(bigint)', '    v_tx := public.begin_roster_tx(', $new$    if exists (select 1 from public.leagues where id = p_league and pool_limit is not null and public.pool_size(pool_limit) < cardinality(v_teams) * roster_size) then
        raise exception 'The draft pool is too small for this many teams. Change it in League settings first.' using errcode = 'check_violation';
    end if;
    v_tx := public.begin_roster_tx($new$);

select pg_temp.pool_edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', '        if not exists (select 1 from public.gymnasts where id = g and active) then', $new$        if not public.in_league_pool(p_league, g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' isn''t in this league''s draft pool';
        end if;
        if not exists (select 1 from public.gymnasts where id = g and active) then$new$);

-- A small pool also limits how many teams can join, and the spots shown on Discord.
select pg_temp.pool_edit('public.guard_league_max_teams()', 'select coalesce(max_teams, 50) into v_max from public.leagues where id', 'select public.league_team_limit(l) into v_max from public.leagues l where id');
select pg_temp.pool_edit('public.discord_league_state(bigint)', 'coalesce(l.max_teams, 50)', 'public.league_team_limit(l)');

-- League settings can change it, and League History says so.
select pg_temp.pool_edit('public.update_league_settings(bigint, jsonb)', '        trade_mode = coalesce(p_patch->>''trade_mode'', trade_mode),', '        pool_limit = case when p_patch ? ''pool_limit'' then nullif(p_patch->>''pool_limit'', '''') else pool_limit end,
        trade_mode = coalesce(p_patch->>''trade_mode'', trade_mode),');
select pg_temp.pool_edit('public.log_league_rules()', '''draft_order''])', '''draft_order'', ''pool_limit''])');

revoke all on function public.fits_pool(text, bigint), public.in_league_pool(bigint, bigint), public.pool_size(text), public.league_team_limit(public.leagues),
    public.guard_pool_limit(), public.guard_league_pool() from public, anon, authenticated;
commit;
