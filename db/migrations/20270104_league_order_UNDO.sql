-- Put the site back to a version before v0.3.112 first: newer ones read my_order.
begin;
drop function if exists public.set_league_order(bigint[]);
alter table public.league_members drop column if exists my_order;
commit;
