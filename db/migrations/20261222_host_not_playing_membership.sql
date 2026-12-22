-- Applied live Dec 22 2026 (01:52 UTC). A league host who isn't playing gets a membership with
-- is_playing = false: it opens every league page and host tool but never has a team.
alter table public.league_members add column if not exists is_playing boolean not null default true;

create or replace function public.guard_member_is_playing()
 returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
    if tg_op = 'INSERT' then
        if not new.is_playing and not exists (select 1 from public.leagues where id = new.league_id and commissioner_id = new.user_id) then
            raise exception 'Only the league host can join without a team' using errcode = 'check_violation';
        end if;
    elsif new.is_playing is distinct from old.is_playing then
        new.is_playing := old.is_playing;
    end if;
    return new;
end $$;
drop trigger if exists league_members_is_playing on public.league_members;
create trigger league_members_is_playing before insert or update on public.league_members
    for each row execute function public.guard_member_is_playing();

-- enforce_roster_rules: also raises 'The league host isn''t playing in this league, so they have no roster'
-- when a gymnast is inserted for a member with is_playing = false (full function in the live database).

-- Autodraft, draft order and waiver order only count teams that play (patched in place):
do $$
declare d text;
begin
  d := pg_get_functiondef('public.run_autodraft_internal'::regproc);
  d := replace(d, 'from public.league_members where league_id = p_league;', 'from public.league_members where league_id = p_league and is_playing;');
  execute d;
  d := pg_get_functiondef('public.set_draft_order'::regproc);
  d := replace(d, 'select count(*) from public.league_members where league_id = p_league)', 'select count(*) from public.league_members where league_id = p_league and is_playing)');
  d := replace(d, 'select id from public.league_members where league_id = p_league))', 'select id from public.league_members where league_id = p_league and is_playing))');
  execute d;
  d := pg_get_functiondef('public.waiver_base_order'::regproc);
  d := replace(d, 'where m.league_id = p_league', 'where m.league_id = p_league and m.is_playing');
  execute d;
end $$;
