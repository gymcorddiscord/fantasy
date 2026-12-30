-- Undoes 20270403_type_scores.sql. Put the older site back first. Typed scores stay and count, but RTN's replace them again from then on.
-- Adding a meet in Admin keeps working: the old way always failed, so it isn't brought back.
-- To put the update in again after this, leave out its admin_save_meet lines: they're still in.
begin;
set local lock_timeout = '3s';
do $$
declare v text;
begin
    if to_regprocedure('public.apply_rtn_meet_results(bigint, jsonb)') is not null then
        v := pg_get_functiondef('public.apply_rtn_meet_results(bigint, jsonb)'::regprocedure);
        v := replace(v, ' source_score = case when scores.typed_at is not null then excluded.score end,', '');
        v := replace(v, ' or (scores.typed_at is not null and scores.source_score is distinct from excluded.score)', '');
        if v like '%typed_at%' then raise exception 'The loader has changed. Check it, then update this file.'; end if;
        execute v;
    end if;
end $$;
-- People who only type in scores are players again. Who typed what stays in two tables nobody can read from a browser.
alter table public.typed_scores rename to typed_scores_before_undo;
create table public.typed_rows_before_undo as select id, score, typed_score, source_score, typed_at from public.scores where typed_at is not null;
alter table public.typed_rows_before_undo enable row level security;
revoke all on public.typed_rows_before_undo from public, anon, authenticated;
update public.profiles set role = 'player' where role = 'scorer';
drop function public.owner_score_people(text);
drop function public.owner_set_score_access(uuid, boolean);
drop function public.admin_type_score(bigint, bigint, text, numeric);
drop function public.admin_score_meets(int, int);
drop function public.can_type_scores();
drop function public.score_sheet_over(bigint);
drop function public.score_sheet_opens_at(date, text);
drop trigger keep_typed_score on public.scores;
drop function public.keep_typed_score();
alter table public.scores drop column typed_score, drop column source_score, drop column typed_at;
commit;
