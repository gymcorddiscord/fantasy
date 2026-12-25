-- Drafts with long draft lists in a league that limits its draft pool take a second or two instead of half a minute or more.
-- The pool is worked out once for each pick, not once for each gymnast on the list. Who gets picked doesn't change.
begin;
set local lock_timeout = '3s';
do $$
declare
    v text;
    x record;
begin
    for x in select * from (values
        ('public.run_autodraft_internal(bigint)', $a$public.in_league_pool(p_league, d.gymnast_id) and public.same_school_teammate(v_member, d.gymnast_id) is null$a$,
         $b$((select pool_limit from public.leagues where id = p_league) is null or d.gymnast_id in (select p.id from public.pool_gymnasts((select pool_limit from public.leagues where id = p_league)) p)) and (not public.pool_has((select pool_limit from public.leagues where id = p_league), 'one_per_school') or public.same_school_teammate(v_member, d.gymnast_id) is null)$b$),
        ('public.live_draft_autopick(bigint)', $a$public.in_league_pool(p_league, e.gymnast_id) and public.same_school_teammate(v_team, e.gymnast_id) is null$a$,
         $b$((select pool_limit from public.leagues where id = p_league) is null or e.gymnast_id in (select p.id from public.pool_gymnasts((select pool_limit from public.leagues where id = p_league)) p)) and (not public.pool_has((select pool_limit from public.leagues where id = p_league), 'one_per_school') or public.same_school_teammate(v_team, e.gymnast_id) is null)$b$)
    ) as t(fn, was, becomes) loop
        v := pg_get_functiondef(x.fn::regprocedure);
        if length(v) - length(replace(v, x.was, '')) <> length(x.was) then
            raise exception '% has changed. Check it, then update this file.', x.fn;
        end if;
        execute replace(v, x.was, x.becomes);
    end loop;
end $$;
commit;
