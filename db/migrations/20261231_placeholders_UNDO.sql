-- Undo of 20261231_placeholders.sql. Take the site back to the version before v0.3.82 first: it reads leagues.placeholders.
-- Leagues that were locked early open again until Week 1 locks.
begin;
drop function public.set_placeholders(bigint, boolean);
do $$
declare v text := pg_get_functiondef('public.enforce_roster_rules()'::regprocedure);
begin
    v := replace(v, $x$        if not v_priv and auth.uid() is not null and v_league.placeholders then
            raise exception 'The league host locked rosters. Ask them if something needs fixing.' using errcode = 'check_violation';
        end if;
$x$, '');
    v := replace(v, $x$        if not v_priv and auth.uid() is not null and exists (select 1 from public.leagues where id = old.league_id and placeholders)
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'The league host locked rosters. Ask them if something needs fixing.' using errcode = 'check_violation';
        end if;
$x$, '');
    if position('placeholders' in v) > 0 then raise exception 'enforce_roster_rules() has changed. Undo it by hand.'; end if;
    execute v;
    execute replace(pg_get_functiondef('public.log_league_rules()'::regprocedure), ' ''placeholders'',', '');
end $$;
alter table public.leagues drop column placeholders;
commit;
