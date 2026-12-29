-- Trade lists (waiver claims) lose the limit of 15 that players ran into. A list now has every gymnast wanted
-- for every one to drop, so 4 and 4 already made 16.
--   * A safety stop stays, well above what a list needs: 100 waiting per team, and 200 new ones a day
--     (a full list, and another one after waivers run).
--   * A trade's result and dates can only be written by the site's own jobs.
--   * order_trade_list(): saves a whole order in one go. The site used to send one request for every trade on the list.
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

select pg_temp.edit('public.validate_waiver_claim()', 'if v_pending >= 15 then
            raise exception ''You can have up to 15 pending claims''', 'if v_pending >= 100 then
            raise exception ''Your trade list can hold up to 100 trades. Remove some to add more.''');
select pg_temp.edit('public.limit_new_rows()', 'and status = ''pending'') >= 15 then
            raise exception ''You can have up to 15 pending claims''', 'and status = ''pending'') >= 100 then
            raise exception ''Your trade list can hold up to 100 trades. Remove some to add more.''');
select pg_temp.edit('public.limit_new_rows()', '>= 100 then
            raise exception ''That''''s a lot of claims for one day. Try again tomorrow.''', '>= 200 then
            raise exception ''That''''s a lot of trades for one day. Try again tomorrow.''');

select pg_temp.edit('public.validate_waiver_claim()', '    select * into v_league from public.leagues where id = new.league_id;', '    -- Players choose who and in which order. The rest is filled in by the site''s own jobs.
    if tg_op = ''INSERT'' then
        new.result_note := null;
        new.run_id := null;
    else
        new.result_note := old.result_note;
        new.run_id := old.run_id;
        new.created_at := old.created_at;
    end if;
    select * into v_league from public.leagues where id = new.league_id;');

-- Only the order changes, so it still works when a gymnast on the list has just joined another team.
create function public.order_trade_list(p_member bigint, p_ids bigint[]) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_league bigint;
begin
    select league_id into v_league from public.league_members where id = p_member and user_id = auth.uid();
    if v_league is null then
        raise exception 'That isn''t your team' using errcode = '42501';
    end if;
    if coalesce(cardinality(p_ids), 0) > 200 then
        raise exception 'That list is too long' using errcode = 'check_violation';
    end if;
    -- Waits for a waiver run that's going on. What it settled is left alone.
    perform 1 from public.leagues where id = v_league for key share;
    -- One at a time for each team, also from two devices.
    perform 1 from public.league_members where id = p_member for no key update;
    perform set_config('gymcord.privileged', 'on', true);
    -- Trades added on another device since then keep their order, after these.
    update public.waiver_claims c set rank = o.place
      from (select w.id, row_number() over (order by array_position(p_ids, w.id) nulls last, w.rank, w.id) as place
              from public.waiver_claims w where w.league_member_id = p_member and w.status = 'pending') o
     where c.id = o.id and c.status = 'pending' and c.rank <> o.place;
    perform set_config('gymcord.privileged', '', true);
end $function$;
revoke all on function public.order_trade_list(bigint, bigint[]) from public, anon, authenticated;
grant execute on function public.order_trade_list(bigint, bigint[]) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
