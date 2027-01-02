-- Undoes 20270514_more_themes.sql. Put the sites and the bot back first, because their pages ask for these types.
-- It stops when a league uses one: change that league's themes or draft pool first, or picks would be refused.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;
-- Nobody can save one between this check and the end.
lock table public.leagues in share row exclusive mode;
do $$ begin
    if exists (select 1 from public.leagues l where concat_ws('+', l.pool_limit, (select string_agg(r ->> 't', '+') from jsonb_array_elements(l.round_themes) r)) ~ '(^|[+:,])(home:|mascot:|stayed_home|same_initials)') then
        raise exception 'A league uses one of these themes. Nothing was changed.';
    end if;
end $$;

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.edit('public.theme_ok(text)', $a$bool_and(public.is_extra_type(x) or x in ($a$, $b$bool_and(x in ($b$);
select pg_temp.edit('public.pool_limit_ok(text)', $a$bool_and(public.is_extra_type(k) or k in ($a$, $b$bool_and(k in ($b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$where f.elite)
            or g.id = any (e.kinds))
       and (s.homes = '{}' or g.id = any (e.homes))
       and (s.mascots = '{}' or g.id = any (e.mascots))
       and (not s.stayed or g.id = any (e.stayed))
       and (not s.initials or g.id = any (e.initials))
       and (not s.injured$a$,
$b$where f.elite))
       and (not s.injured$b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$          from parts),
    -- Looked up once, not for every gymnast: this runs on every pick.
    extras as materialized (
        select case when exists (select 1 from unnest(s.kinds) k where public.is_extra_type(k)) then array(select e.id from public.extra_type_gymnasts(s.kinds) e) else '{}' end as kinds,
               case when s.homes <> '{}' then array(select e.id from public.extra_type_gymnasts(s.homes) e) end as homes,
               case when s.mascots <> '{}' then array(select e.id from public.extra_type_gymnasts(s.mascots) e) end as mascots,
               case when s.stayed then array(select e.id from public.extra_type_gymnasts('{stayed_home}') e) end as stayed,
               case when s.initials then array(select e.id from public.extra_type_gymnasts('{same_initials}') e) end as initials
          from schools s)
    select g.id from public.gymnasts g, schools s, extras e
$a$, $b$          from parts)
    select g.id from public.gymnasts g, schools s
$b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$               array(select y from unnest(x) y where y like 'home:%') as homes, array(select y from unnest(x) y where y like 'mascot:%') as mascots,
               coalesce('stayed_home' = any (x), false) as stayed, coalesce('same_initials' = any (x), false) as initials,
               coalesce('transfers' = any (x), false) as transfers,$a$,
$b$               coalesce('transfers' = any (x), false) as transfers,$b$);
drop function public.extra_type_gymnasts(text[]), public.is_extra_type(text);
alter table public.ncaa_teams drop column mascot, drop column state;
commit;
