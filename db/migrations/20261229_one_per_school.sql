-- A third draft pool limit: each team can have at most one gymnast from each school.
-- leagues.pool_limit = 'one_per_school'. Everyone is in the pool; what counts is who the team already has.
-- Goes after 20261228_draft_pool_limits.sql. Existing leagues don't change.
begin;

create or replace function public.pool_gymnasts(p_limit text)
returns table (id bigint) language sql stable as $function$
    select g.id from public.gymnasts g left join public.ncaa_teams t on t.id = g.ncaa_team_id
     where p_limit is null
        or p_limit = 'one_per_school'
        -- A redshirt counts with her class, like the class filter on the site.
        or (p_limit = 'freshmen' and g.class_year ~* '^(R-)?FR$')
        or 'conference:' || t.conference = p_limit
$function$;

-- How many teams a limit can fill, whatever order people pick in.
-- With one per school, a school with as many gymnasts as there are teams can never run out, so every team needs that many schools of that size.
create or replace function public.pool_teams(p_limit text, p_roster_size integer)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when p_limit = 'one_per_school' then
        coalesce((select count(*)::int as n from public.gymnasts where active and ncaa_team_id is not null
                   group by ncaa_team_id order by n desc offset p_roster_size - 1 limit 1), 0)
    else public.pool_size(p_limit) / p_roster_size end
$function$;

-- Who on this team is from the same school, when the league allows one. Null when there's no problem.
create or replace function public.same_school_teammate(p_member bigint, p_gymnast bigint, p_dropping bigint[] default '{}')
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select x.first_name || ' ' || x.last_name
      from public.league_members m
      join public.leagues l on l.id = m.league_id and l.pool_limit = 'one_per_school'
      join public.gymnasts g on g.id = p_gymnast
      join public.roster_gymnasts r on r.league_member_id = m.id and r.gymnast_id <> all (p_dropping) and r.gymnast_id <> p_gymnast
      join public.gymnasts x on x.id = r.gymnast_id and x.ncaa_team_id = g.ncaa_team_id
     where m.id = p_member limit 1
$function$;

create or replace function public.league_team_limit(l public.leagues)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when l.pool_limit is null then coalesce(l.max_teams, 50)
                else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end
$function$;

create or replace function pg_temp.school_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.school_edit('public.guard_pool_limit()', '    if new.pool_limit is null or not (v_changed or new.roster_size <> old.roster_size) then', $new$    if v_changed and tg_op = 'UPDATE' and new.pool_limit = 'one_per_school' and exists (
        select 1 from public.roster_gymnasts r join public.gymnasts g on g.id = r.gymnast_id
         where r.league_id = new.id group by r.league_member_id, g.ncaa_team_id having count(*) > 1) then
        raise exception 'A team already has two gymnasts from one school' using errcode = 'check_violation';
    end if;
    if new.pool_limit is null or not (v_changed or new.roster_size <> old.roster_size) then$new$);
select pg_temp.school_edit('public.guard_pool_limit()', '    if v_size < v_teams * new.roster_size then', $new$    if new.pool_limit = 'one_per_school' and public.pool_teams(new.pool_limit, new.roster_size) < v_teams then
        raise exception 'With one gymnast per school, there''s no room for % teams of %', v_teams, new.roster_size using errcode = 'check_violation';
    end if;
    if v_size < v_teams * new.roster_size then$new$);

select pg_temp.school_edit('public.live_draft_start(bigint)', 'public.pool_size(pool_limit) < cardinality(v_teams) * roster_size', 'public.pool_teams(pool_limit, roster_size) < cardinality(v_teams)');

-- Every way onto a team, and claims, which only work if the teammate from the same school is the one being dropped.
select pg_temp.school_edit('public.guard_league_pool()', '    return new;', $new$    if exists (select 1 from public.leagues where id = new.league_id and pool_limit = 'one_per_school')
       and not exists (select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = v_gymnast) then
        -- Two adds at the same moment take turns, so they see each other.
        perform pg_advisory_xact_lock(hashtext('one_per_school'), new.league_member_id::int);
        v_name := public.same_school_teammate(new.league_member_id, v_gymnast, array_remove(array[(to_jsonb(new) ->> 'drop_gymnast_id')::bigint], null));
        if v_name is not null then
            raise exception 'Each team can have one gymnast per school, and this one already has %', v_name using errcode = 'check_violation';
        end if;
    end if;
    return new;$new$);

create trigger ac_league_pool_drop before update of drop_gymnast_id on public.waiver_claims for each row execute function public.guard_league_pool();

-- Drafts skip schools the team already has. The team's schools are read once per pick, and only in these leagues.
select pg_temp.school_edit(f, ' = g.id) and (', ' = g.id) and ((select pool_limit from public.leagues where id = p_league) is distinct from ''one_per_school'' or g.ncaa_team_id not in (select x.ncaa_team_id from public.roster_gymnasts y join public.gymnasts x on x.id = y.gymnast_id where y.league_member_id = ' || v || ' and x.ncaa_team_id is not null)) and ('),
       pg_temp.school_edit(f, 'and public.in_league_pool(p_league, ' || e || '.gymnast_id)', 'and public.in_league_pool(p_league, ' || e || '.gymnast_id) and public.same_school_teammate(' || v || ', ' || e || '.gymnast_id) is null')
  from (values ('public.run_autodraft_internal(bigint)'::regprocedure, 'v_member', 'd'), ('public.live_draft_autopick(bigint)'::regprocedure, 'v_team', 'e')) x(f, v, e);

-- A claim that stopped fitting, because an earlier one won, is marked instead of stopping the whole run.
select pg_temp.school_edit('public.run_waivers_internal(bigint, timestamp with time zone, uuid, uuid)', '                insert into public.league_transactions (league_id, kind, actor_id, note, waiver_run_id)', $new$                if public.same_school_teammate(v_member, c.add_gymnast_id, array_remove(array[c.drop_gymnast_id], null)) is not null then
                    update public.waiver_claims set status = 'invalid', result_note = 'You already had a gymnast from that school', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                insert into public.league_transactions (league_id, kind, actor_id, note, waiver_run_id)$new$);

select pg_temp.school_edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', '    select count(*) into v_n from public.roster_gymnasts where league_member_id = p_member;', $new$    if exists (select 1 from public.leagues where id = p_league and pool_limit = 'one_per_school') and exists (
        select 1 from public.gymnasts x
         where x.id = any (p_add) or (x.id <> all (p_drop) and x.id in (select gymnast_id from public.roster_gymnasts where league_member_id = p_member))
         group by x.ncaa_team_id having count(*) > 1 and bool_or(x.id = any (p_add))) then
        return 'Each team can have one gymnast per school, and this would make two';
    end if;
    select count(*) into v_n from public.roster_gymnasts where league_member_id = p_member;$new$);

revoke all on function public.pool_teams(text, integer), public.same_school_teammate(bigint, bigint, bigint[]) from public, anon, authenticated;
commit;
