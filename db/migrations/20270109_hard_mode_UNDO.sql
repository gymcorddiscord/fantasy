-- Undoes 20270109_hard_mode.sql. Put the older site back first: this one reads leagues.hard_mode.
begin;
create or replace function pg_temp.hard_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.hard_edit(f, 'case when (select hard_mode from public.leagues where id = p_league) then random() end, ', '')
  from unnest(array['public.run_autodraft_internal(bigint)', 'public.live_draft_autopick(bigint)']::regprocedure[]) f;
select pg_temp.hard_edit('public.update_league_settings(bigint, jsonb)', '        hard_mode = coalesce((p_patch->>''hard_mode'')::boolean, hard_mode),
', '');
select pg_temp.hard_edit('public.log_league_rules()', '''hard_mode'', ', '');
drop trigger leagues_hard_mode on public.leagues;
drop function public.guard_hard_mode();
alter table public.leagues drop column hard_mode;
commit;
