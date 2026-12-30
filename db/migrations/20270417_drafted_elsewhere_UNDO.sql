-- Takes back 20270417_drafted_elsewhere.sql, with every list players pasted. Teams stay as they are.
-- Put the older site back first, and don't run it during a draft in a leftover league.
begin;
set local lock_timeout = '3s';
create or replace function public.leftover_taken(p_member bigint)
returns table (id bigint) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select o.id from public.other_teams_gymnasts(p_member) o
     where exists (select 1 from public.league_members m join public.leagues l on l.id = m.league_id
                    where m.id = p_member and public.pool_has(l.pool_limit, 'leftovers'))
$function$;
drop function public.save_elsewhere_gymnasts(bigint, bigint[]);
do $$
declare
    v text;
    x record;
begin
    for x in select * from (values
        ('public.run_autodraft_internal(bigint)', $a$    perform public.settle_groups(p_league);
    perform public.drop_long_elsewhere_lists(p_league);
$a$, $b$    perform public.settle_groups(p_league);
$b$),
        ('public.live_draft_begin(bigint)', $a$    perform public.settle_groups(p_league);
    perform public.drop_long_elsewhere_lists(p_league);
$a$, $b$    perform public.settle_groups(p_league);
$b$),
        ('league_backups.tables()', $a$(1, 'leagues', 'id = $1'),
           (40, 'elsewhere_gymnasts', 'league_id = $1'),$a$, $b$(1, 'leagues', 'id = $1'),$b$),
        ('league_backups.restore(bigint, timestamp with time zone)', $a$in ('roster_gymnasts', 'elsewhere_gymnasts', $a$, $b$in ('roster_gymnasts', $b$)
    ) as t(fn, was, becomes) loop
        v := pg_get_functiondef(x.fn::regprocedure);
        if length(v) - length(replace(v, x.was, '')) <> length(x.was) then
            raise exception '% has changed. Check it, then update this file.', x.fn;
        end if;
        execute replace(v, x.was, x.becomes);
    end loop;
end $$;
drop function public.drop_long_elsewhere_lists(bigint);
drop function public.elsewhere_problem(bigint, int);
drop table public.elsewhere_gymnasts;
notify pgrst, 'reload schema';
commit;
