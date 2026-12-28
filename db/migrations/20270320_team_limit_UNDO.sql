-- Undoes 20270320_team_limit.sql. Put the older site back first. Limits that hosts have set stay.
begin;
drop function public.set_team_limit(bigint, int);
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('public.log_league_rules()', '''max_teams'', ', '');
commit;
