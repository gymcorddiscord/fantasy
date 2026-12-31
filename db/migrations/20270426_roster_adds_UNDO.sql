-- Takes back 20270426_roster_adds.sql.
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
select pg_temp.edit('public.enforce_roster_rules()', $a$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and league_member_id = new.league_member_id and gymnast_id = new.gymnast_id)$a$, $b$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id)$b$);
select pg_temp.edit('public.guard_every_team_roster()', $a$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and league_member_id = new.league_member_id and gymnast_id = new.gymnast_id)$a$, $b$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id)$b$);
select pg_temp.edit('public.guard_round_roster()', $a$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and league_member_id = new.league_member_id and gymnast_id = new.gymnast_id)$a$, $b$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id)$b$);
drop trigger aa_wait_for_own_drop on public.roster_gymnasts;
drop function public.wait_for_own_drop();
commit;
