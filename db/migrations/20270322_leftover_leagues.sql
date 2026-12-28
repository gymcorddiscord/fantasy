-- Leftover leagues: nobody can draft or add a gymnast who's on one of their other teams. It's a part of leagues.pool_limit, 'leftovers',
-- so it goes with every other limit. Each player has their own pool, checked when a gymnast joins a team: someone added to another team
-- afterwards stays on both. Leagues without it don't change.
-- Nothing changes until a host picks it, which needs the new site.
begin;
set local lock_timeout = '3s';

-- Everyone on this player's teams in other leagues.
create or replace function public.other_teams_gymnasts(p_member bigint)
returns table (id bigint) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select r.gymnast_id
      from public.league_members m
      join public.league_members x on x.user_id = m.user_id and x.id <> m.id
      join public.roster_gymnasts r on r.league_member_id = x.id
     where m.id = p_member
$function$;

-- Who this team can't add because its league is a leftover league. Nobody in every other league.
create or replace function public.leftover_taken(p_member bigint)
returns table (id bigint) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select o.id from public.other_teams_gymnasts(p_member) o
     where exists (select 1 from public.league_members m join public.leagues l on l.id = m.league_id
                    where m.id = p_member and public.pool_has(l.pool_limit, 'leftovers'))
$function$;

-- Only the database's own rules use these.
revoke all on function public.other_teams_gymnasts(bigint), public.leftover_taken(bigint) from public, anon, authenticated;

do $$
declare
    v text;
    x record;
begin
    for x in select * from (values
        -- A limit can have the new part.
        ('public.pool_limit_ok(text)', $a$x in ('freshmen', 'one_per_school')$a$, $b$x in ('freshmen', 'one_per_school', 'leftovers')$b$),
        -- Drafts: from the draft list, then the site's own choice.
        ('public.run_autodraft_internal(bigint)', $a$public.same_school_teammate(v_member, d.gymnast_id) is null)$a$,
         $b$public.same_school_teammate(v_member, d.gymnast_id) is null) and d.gymnast_id not in (select o.id from public.leftover_taken(v_member) o)$b$),
        ('public.run_autodraft_internal(bigint)', $a$r.league_id = p_league and r.gymnast_id = g.id)$a$,
         $b$r.league_id = p_league and r.gymnast_id = g.id) and g.id not in (select o.id from public.leftover_taken(v_member) o)$b$),
        ('public.live_draft_autopick(bigint)', $a$public.same_school_teammate(v_team, e.gymnast_id) is null)$a$,
         $b$public.same_school_teammate(v_team, e.gymnast_id) is null) and e.gymnast_id not in (select o.id from public.leftover_taken(v_team) o)$b$),
        ('public.live_draft_autopick(bigint)', $a$r.league_id = p_league and r.gymnast_id = g.id)$a$,
         $b$r.league_id = p_league and r.gymnast_id = g.id) and g.id not in (select o.id from public.leftover_taken(v_team) o)$b$),
        -- Everything that puts a gymnast on a team, and claims when they're made.
        ('public.guard_league_pool()', $a$    return new;
end$a$, $b$    -- Someone who's already on this team stays: that's a new roster order, or a team that's being brought back.
    if coalesce(current_setting('gymcord.team_back', true), '') <> 'on'
       and v_gymnast in (select o.id from public.leftover_taken(new.league_member_id) o)
       and not exists (select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = v_gymnast) then
        select first_name || ' ' || last_name into v_name from public.gymnasts where id = v_gymnast;
        raise exception '% is on another team run by the same player. This is a leftover league, so pick someone else.', coalesce(v_name, 'That gymnast') using errcode = 'check_violation';
    end if;
    return new;
end$b$),
        -- A claim that stopped fitting is marked, so it doesn't stop the whole run.
        ('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                if public.same_school_teammate($a$,
         $b$                if c.add_gymnast_id in (select o.id from public.leftover_taken(v_member) o) then
                    update public.waiver_claims set status = 'invalid', result_note = 'This gymnast joined another of your teams', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                if public.same_school_teammate($b$),
        ('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $a$        if not exists (select 1 from public.gymnasts where id = g and active) then$a$,
         $b$        if g in (select o.id from public.leftover_taken(p_member) o) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' is on another team run by the same player, and this is a leftover league';
        end if;
        if not exists (select 1 from public.gymnasts where id = g and active) then$b$),
        -- A team that was removed comes back with everyone it had.
        ('public.restore_removed_team(bigint)', $a$    foreach g in array t.gymnast_ids loop$a$,
         $b$    perform set_config('gymcord.team_back', 'on', true);
    foreach g in array t.gymnast_ids loop$b$),
        ('public.restore_removed_team(bigint)', $a$    perform public.end_roster_tx();$a$,
         $b$    perform set_config('gymcord.team_back', '', true);
    perform public.end_roster_tx();$b$),
        -- Turning it on when a team already breaks it.
        ('public.guard_pool_limit()', $a$    if new.pool_limit is null or not (v_changed$a$,
         $b$    if tg_op = 'UPDATE' and public.pool_has(new.pool_limit, 'leftovers') and not public.pool_has(old.pool_limit, 'leftovers') then
        select g.first_name || ' ' || g.last_name into v_name
          from public.roster_gymnasts r join public.gymnasts g on g.id = r.gymnast_id
         where r.league_id = new.id and r.gymnast_id in (select o.id from public.other_teams_gymnasts(r.league_member_id) o) order by r.id limit 1;
        if v_name is not null then
            raise exception '% is already on two teams run by the same player, so this can''t be a leftover league', v_name using errcode = 'check_violation';
        end if;
    end if;
    if new.pool_limit is null or not (v_changed$b$)
    ) as t(fn, was, becomes) loop
        v := pg_get_functiondef(x.fn::regprocedure);
        if length(v) - length(replace(v, x.was, '')) <> length(x.was) then
            raise exception '% has changed. Check it, then update this file.', x.fn;
        end if;
        execute replace(v, x.was, x.becomes);
    end loop;
end $$;
commit;
