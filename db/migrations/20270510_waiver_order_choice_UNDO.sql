-- Takes back 20270510_waiver_order_choice.sql. Put the site back first. Every league goes back to the lowest season total first, and what hosts chose is lost.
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
select pg_temp.edit('public.waiver_standings_order(bigint)', 'FUNCTION public.waiver_standings_order(', 'FUNCTION public.waiver_base_order(');
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', 'v_base := public.waiver_order_at(p_league, coalesce(p_scheduled_for, public.waiver_due_at(p_league)));',
                    'v_base := public.waiver_base_order(p_league);');
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$
        waiver_first = coalesce(p_patch->>'waiver_first', waiver_first),$a$, '');
select pg_temp.edit('public.log_league_rules()', $a$'waiver_first', $a$, '');
drop function public.waiver_due_at(bigint), public.waiver_order_at(bigint, timestamptz), public.waiver_standings_order(bigint);
alter table public.leagues drop column waiver_first;
commit;
