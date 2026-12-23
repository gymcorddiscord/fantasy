-- Takes "one gymnast per school" out again. Put the older site back first.
-- Leagues that used it go back to everyone. Teams keep the gymnasts they have. Run this before 20261228_draft_pool_limits_UNDO.sql.
begin;
alter table public.leagues disable trigger leagues_pool_limit;
update public.leagues set pool_limit = null where pool_limit = 'one_per_school';
alter table public.leagues enable trigger leagues_pool_limit;
drop trigger ac_league_pool_drop on public.waiver_claims;

create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $function$
    select g.id from public.gymnasts g left join public.ncaa_teams t on t.id = g.ncaa_team_id
     where p_limit is null
        -- A redshirt counts with her class, like the class filter on the site.
        or (p_limit = 'freshmen' and g.class_year ~* '^(R-)?FR$')
        or 'conference:' || t.conference = p_limit
$function$;

create or replace function public.league_team_limit(l public.leagues)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when l.pool_limit is null then coalesce(l.max_teams, 50)
                else least(coalesce(l.max_teams, 50), public.pool_size(l.pool_limit) / l.roster_size) end
$function$;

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

create or replace function pg_temp.school_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.school_edit('public.live_draft_start(bigint)', 'public.pool_teams(pool_limit, roster_size) < cardinality(v_teams)', 'public.pool_size(pool_limit) < cardinality(v_teams) * roster_size');
select pg_temp.school_edit(f, ' and ((select pool_limit from public.leagues where id = p_league) is distinct from ''one_per_school'' or g.ncaa_team_id not in (select x.ncaa_team_id from public.roster_gymnasts y join public.gymnasts x on x.id = y.gymnast_id where y.league_member_id = ' || v || ' and x.ncaa_team_id is not null))', ''),
       pg_temp.school_edit(f, ' and public.same_school_teammate(' || v || ', ' || e || '.gymnast_id) is null', '')
  from (values ('public.run_autodraft_internal(bigint)'::regprocedure, 'v_member', 'd'), ('public.live_draft_autopick(bigint)'::regprocedure, 'v_team', 'e')) x(f, v, e);
select pg_temp.school_edit('public.run_waivers_internal(bigint, timestamp with time zone, uuid, uuid)', $old$                if public.same_school_teammate(v_member, c.add_gymnast_id, array_remove(array[c.drop_gymnast_id], null)) is not null then
                    update public.waiver_claims set status = 'invalid', result_note = 'You already had a gymnast from that school', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
$old$, '');
select pg_temp.school_edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $old$    if exists (select 1 from public.leagues where id = p_league and pool_limit = 'one_per_school') and exists (
        select 1 from public.gymnasts x
         where x.id = any (p_add) or (x.id <> all (p_drop) and x.id in (select gymnast_id from public.roster_gymnasts where league_member_id = p_member))
         group by x.ncaa_team_id having count(*) > 1 and bool_or(x.id = any (p_add))) then
        return 'Each team can have one gymnast per school, and this would make two';
    end if;
$old$, '');
drop function public.pool_teams(text, integer), public.same_school_teammate(bigint, bigint, bigint[]);
commit;
