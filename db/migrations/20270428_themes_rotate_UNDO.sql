-- Undoes 20270428_themes_rotate.sql, after the sites are back. Leagues that were switched to rotating stay that way.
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
select pg_temp.edit('public.guard_round_themes()', $b$    if new.themes_spun and new.autodraft_completed_at is null then new.draft_order := 'rotating'; end if;
$b$, '');
commit;
