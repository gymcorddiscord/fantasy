-- Uncommitted gymnasts (team "Uncommitted") are not in the player pool and
-- not on rosters (Christa, Dec 21 2026). Every pool check (draft, roster adds,
-- waivers, trade requests, autodraft) uses gymnasts.active, so keep them
-- inactive, also through future imports, and take them off current rosters.
create or replace function public.uncommitted_not_in_pool()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if new.ncaa_team_id is not null and exists (select 1 from public.ncaa_teams where id = new.ncaa_team_id and name = 'Uncommitted') then
        new.active := false;
    end if;
    return new;
end $$;
drop trigger if exists gymnasts_uncommitted_not_in_pool on public.gymnasts;
create trigger gymnasts_uncommitted_not_in_pool before insert or update of ncaa_team_id, active on public.gymnasts
    for each row execute function public.uncommitted_not_in_pool();
update public.gymnasts set active = false
 where active and ncaa_team_id in (select id from public.ncaa_teams where name = 'Uncommitted');
delete from public.draft_list_entries
 where gymnast_id in (select g.id from public.gymnasts g join public.ncaa_teams t on t.id = g.ncaa_team_id where t.name = 'Uncommitted');
delete from public.roster_gymnasts
 where gymnast_id in (select g.id from public.gymnasts g join public.ncaa_teams t on t.id = g.ncaa_team_id where t.name = 'Uncommitted');
