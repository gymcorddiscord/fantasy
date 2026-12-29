-- Undoes 20270331_no_trade_list_limit.sql. Put the older site back first. Trades on lists longer than 15 stay and can be removed, but not added, moved or changed until the list is under 15.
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
select pg_temp.edit('public.validate_waiver_claim()', 'if v_pending >= 100 then
            raise exception ''Your trade list can hold up to 100 trades. Remove some to add more.''', 'if v_pending >= 15 then
            raise exception ''You can have up to 15 pending claims''');
select pg_temp.edit('public.limit_new_rows()', 'and status = ''pending'') >= 100 then
            raise exception ''Your trade list can hold up to 100 trades. Remove some to add more.''', 'and status = ''pending'') >= 15 then
            raise exception ''You can have up to 15 pending claims''');
select pg_temp.edit('public.limit_new_rows()', '>= 200 then
            raise exception ''That''''s a lot of trades for one day. Try again tomorrow.''', '>= 100 then
            raise exception ''That''''s a lot of claims for one day. Try again tomorrow.''');
select pg_temp.edit('public.validate_waiver_claim()', '    -- Players choose who and in which order. The rest is filled in by the site''s own jobs.
    if tg_op = ''INSERT'' then
        new.result_note := null;
        new.run_id := null;
    else
        new.result_note := old.result_note;
        new.run_id := old.run_id;
        new.created_at := old.created_at;
    end if;
    select * into v_league from public.leagues where id = new.league_id;', '    select * into v_league from public.leagues where id = new.league_id;');
drop function public.order_trade_list(bigint, bigint[]);
notify pgrst, 'reload schema';
commit;
