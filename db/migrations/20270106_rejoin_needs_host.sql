-- Someone who quits a league that has its gymnasts, once Week 1 has locked, can only rejoin if the league host lets them.
-- It uses the same list as teams the host removed, so "Let them rejoin" on the Host tab in Trades already works for it.
-- The league host can always come back to their own league.
begin;
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.edit('public.log_member_left()', E'    end if;\n    return old;\nend', $new$    end if;
    -- Only when players leave by themselves, not when an account is deleted. A team that was already removed is on the list.
    if auth.uid() = old.user_id and public.rosters_locked()
       and old.user_id is distinct from (select commissioner_id from public.leagues where id = old.league_id)
       and exists (select 1 from public.roster_gymnasts where league_id = old.league_id)
       and not exists (select 1 from public.removed_teams where league_id = old.league_id and user_id = old.user_id and restored_at is null) then
        insert into public.removed_teams (league_id, user_id, season_year, team_name, gymnast_ids)
        values (old.league_id, old.user_id, public.current_season(), old.team_name,
                coalesce((select array_agg(gymnast_id order by sort_order nulls last, id) from public.roster_gymnasts where league_member_id = old.id), '{}'));
    end if;
    return old;
end$new$);

select pg_temp.edit('public.guard_removed_team()', $old$        if exists (select 1 from public.removed_teams$old$, $new$        if exists (select 1 from public.removed_teams where league_id = new.league_id and user_id = new.user_id and restored_at is null and league_member_id is null and removed_by is null) then
            raise exception 'You left this league. Ask your league host to let you rejoin.' using errcode = 'check_violation';
        end if;
        if exists (select 1 from public.removed_teams$new$);
commit;
