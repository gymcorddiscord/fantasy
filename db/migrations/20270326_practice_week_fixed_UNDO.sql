-- Undoes 20270326_practice_week_fixed.sql. Hosts can only use this again with a site that has the switch.
begin;
set local lock_timeout = '3s';
drop trigger leagues_practice_and_drop on public.leagues;
drop function public.guard_practice_and_drop();
commit;
