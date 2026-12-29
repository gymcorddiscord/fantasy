-- Undoes 20270328_partner_swaps.sql. Put the older site back first. Swaps that happened stay on the rosters and in History; open asks are lost.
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
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', '
                 when r.t = ''partner_swaps'' then ''where 2 = (select count(*) from public.league_members m where m.id in (x.from_member_id, x.to_member_id))''', '');
select pg_temp.edit('league_backups.tables()', ',
           (19, ''partner_swaps'', ''league_id = $1'')', '');
select pg_temp.edit('public.enforce_lineup_up_cap()', '
    perform 1 from public.leagues where id = new.league_id for key share;
    if auth.uid() is not null and not exists (select 1 from public.roster_gymnasts where league_member_id = new.league_member_id and gymnast_id = new.gymnast_id) then
        raise exception ''Your team just changed. Refresh and set your lineup again.'' using errcode = ''check_violation'';
    end if;', '');
select pg_temp.edit('public.log_league_rules()', ' ''partner_swaps'',', '');
drop function public.ask_partner_swap(bigint, bigint, bigint), public.answer_partner_swap(bigint, boolean), public.cancel_partner_swap(bigint),
    public.set_partner_swaps(bigint, boolean), public.do_partner_swap(bigint, bigint, bigint, bigint, bigint), public.partner_swap_problem(bigint, bigint, bigint, bigint),
    public.lock_for_swap(bigint, bigint, bigint);
drop table public.partner_swaps;
alter table public.leagues drop column partner_swaps;
notify pgrst, 'reload schema';
commit;
