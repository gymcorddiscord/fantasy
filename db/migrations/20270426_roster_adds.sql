-- The roster rules for adding a gymnast (lock, size, theme rounds, every team has) now also look at someone who's on another team.
-- Saving a roster order is an insert too, so only gymnasts on the team itself are skipped.
-- And an add of someone who's being dropped from the same team waits until that's saved.
-- Goes after 20270421_alias_mode.sql. Undo: 20270426_roster_adds_UNDO.sql.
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
select pg_temp.edit('public.enforce_roster_rules()', $a$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id)$a$, $b$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and league_member_id = new.league_member_id and gymnast_id = new.gymnast_id)$b$);
select pg_temp.edit('public.guard_every_team_roster()', $a$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id)$a$, $b$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and league_member_id = new.league_member_id and gymnast_id = new.gymnast_id)$b$);
select pg_temp.edit('public.guard_round_roster()', $a$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and gymnast_id = new.gymnast_id)$a$, $b$exists (select 1 from public.roster_gymnasts where league_id = new.league_id and league_member_id = new.league_member_id and gymnast_id = new.gymnast_id)$b$);

-- Only for the player's own team. Otherwise anyone could hold up other teams' trades by asking for their gymnasts.
create function public.wait_for_own_drop()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if coalesce(current_setting('gymcord.privileged', true), '') <> 'on'
       and exists (select 1 from public.league_members where id = new.league_member_id and user_id = auth.uid()) then
        -- As strong as the lock that saving an order takes, so two saves at once take turns.
        -- Whatever league the row names: a wrong one has to wait as well.
        perform 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = new.gymnast_id for update;
    end if;
    return new;
end $$;
revoke all on function public.wait_for_own_drop() from public, anon, authenticated;
-- The name puts it before every other check of a row.
create trigger aa_wait_for_own_drop before insert on public.roster_gymnasts for each row execute function public.wait_for_own_drop();
commit;
