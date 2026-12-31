-- Undoes 20270504_pick_school.sql. The bot can stay as it is: without a school it writes only the name.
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

select pg_temp.edit('public.slow_draft_next_message(bigint)', $b$ 'school', case when p.alias_id is null then (select t.short_name from public.ncaa_teams t where t.id = g.ncaa_team_id) end,$b$, '');
commit;
