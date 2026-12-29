-- Undoes 20270330_one_team_limit.sql. Put the older site back first. Leagues limited to 1 team get room for 2.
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
select pg_temp.edit('public.set_team_limit(bigint, int)',
$b$    if p_teams is null or p_teams not between 1 and 50 then
        raise exception 'Pick between 1 and 50 teams' using errcode = 'check_violation';
    elsif p_teams = 1 and coalesce((to_jsonb(l) ->> 'slow_draft')::boolean, false) then
        raise exception 'A slow draft needs at least two teams' using errcode = 'check_violation';
    end if;$b$,
$a$    if p_teams is null or p_teams not between 2 and 50 then
        raise exception 'Pick between 2 and 50 teams' using errcode = 'check_violation';
    end if;$a$);
update public.leagues set max_teams = 2 where max_teams = 1;
alter table public.leagues drop constraint leagues_max_teams_check;
alter table public.leagues add constraint leagues_max_teams_check check (max_teams between 2 and 50);
commit;
