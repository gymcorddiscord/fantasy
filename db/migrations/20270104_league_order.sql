-- Players choose the order their leagues are listed in.
-- Run this before the site update. Sites without the update keep working.
begin;
set local lock_timeout = '3s';

-- Where this league sits in its player's own list. Null means they never placed it, and those go last, oldest first.
alter table public.league_members add column my_order smallint;
grant select (my_order) on public.league_members to anon, authenticated;

-- Your leagues, top to bottom, by membership id. Ids that aren't yours, or are gone, are skipped.
-- A league of yours that's missing from the list goes last, like a new one.
create function public.set_league_order(p_members bigint[]) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if auth.uid() is null then
        raise exception 'Log in to change the order of your leagues' using errcode = '42501';
    end if;
    if cardinality(p_members) > 500 then
        raise exception 'That''s too many leagues' using errcode = 'check_violation';
    end if;
    if coalesce(cardinality(p_members), 0) = 0 then
        return;
    end if;
    update public.league_members m set my_order = x.n
      from (select mine.id, case when mine.id = any (p_members)
                                 then row_number() over (order by array_position(p_members, mine.id) nulls last) end::smallint as n
              from public.league_members mine
             where mine.user_id = auth.uid()) x
     where m.id = x.id and m.my_order is distinct from x.n;
end $function$;
revoke all on function public.set_league_order(bigint[]) from public, anon;
grant execute on function public.set_league_order(bigint[]) to authenticated;
commit;
