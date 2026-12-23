-- Takes draft pool limits out again. Put the older site back first, because this one reads leagues.pool_limit.
-- Leagues that had a limit go back to everyone. Teams keep the gymnasts they have.
begin;
create or replace function pg_temp.pool_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.pool_edit(f, ' and ((select pool_limit from public.leagues where id = p_league) is null or g.id in (select p.id from public.pool_gymnasts((select pool_limit from public.leagues where id = p_league)) p))', ''),
       pg_temp.pool_edit(f, 'case when (select pool_limit from public.leagues where id = p_league) = ''freshmen'' then (select h.aa - case h.level when ''10'' then 0 else 100 end from public.gymnast_club_highs h where h.gymnast_id = g.id) end desc nulls last, case when (select pool_limit from public.leagues where id = p_league) = ''freshmen'' then random() end, ', '')
  from unnest(array['public.run_autodraft_internal(bigint)', 'public.live_draft_autopick(bigint)']::regprocedure[]) f;
select pg_temp.pool_edit('public.run_autodraft_internal(bigint)', ' and public.in_league_pool(p_league, d.gymnast_id)', '');
select pg_temp.pool_edit('public.live_draft_autopick(bigint)', ' and public.in_league_pool(p_league, e.gymnast_id)', '');
select pg_temp.pool_edit('public.live_draft_start(bigint)', $old$    if exists (select 1 from public.leagues where id = p_league and pool_limit is not null and public.pool_size(pool_limit) < cardinality(v_teams) * roster_size) then
        raise exception 'The draft pool is too small for this many teams. Change it in League settings first.' using errcode = 'check_violation';
    end if;
$old$, '');
select pg_temp.pool_edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $old$        if not public.in_league_pool(p_league, g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' isn''t in this league''s draft pool';
        end if;
$old$, '');
select pg_temp.pool_edit('public.guard_league_max_teams()', 'select public.league_team_limit(l) into v_max from public.leagues l where id', 'select coalesce(max_teams, 50) into v_max from public.leagues where id');
select pg_temp.pool_edit('public.discord_league_state(bigint)', 'public.league_team_limit(l)', 'coalesce(l.max_teams, 50)');
select pg_temp.pool_edit('public.update_league_settings(bigint, jsonb)', '        pool_limit = case when p_patch ? ''pool_limit'' then nullif(p_patch->>''pool_limit'', '''') else pool_limit end,
', '');
select pg_temp.pool_edit('public.log_league_rules()', ', ''pool_limit''])', '])');

drop trigger ac_league_pool on public.roster_gymnasts;
drop trigger ac_league_pool on public.waiver_claims;
drop trigger leagues_pool_limit on public.leagues;
drop function public.guard_league_pool(), public.guard_pool_limit(), public.league_team_limit(public.leagues), public.pool_size(text), public.in_league_pool(bigint, bigint), public.fits_pool(text, bigint), public.pool_gymnasts(text);
alter table public.leagues drop column pool_limit;
commit;
