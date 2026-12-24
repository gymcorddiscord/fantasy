-- To undo the members only reads too (20270125), run this and 20270201's UNDO first.
-- Put the older site back first: the new stats page needs these. This also deletes what's in gymnast_training.
begin;
set local lock_timeout = '3s';
drop function public.gymnast_season_scores(integer);
drop table public.gymnast_training;
notify pgrst, 'reload schema';
commit;
