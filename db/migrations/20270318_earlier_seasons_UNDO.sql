-- Takes the earlier seasons off. The pop-up then says it has no scores for them, as before.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live') then raise exception 'A live draft is running'; end if;
end $$;
drop table if exists public.gymnast_earlier_seasons;
notify pgrst, 'reload schema';
commit;
