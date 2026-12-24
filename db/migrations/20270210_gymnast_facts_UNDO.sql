-- Takes the facts off. The pop-up then shows none.
begin;
set local lock_timeout = '3s';
drop table if exists public.gymnast_facts;
notify pgrst, 'reload schema';
commit;
