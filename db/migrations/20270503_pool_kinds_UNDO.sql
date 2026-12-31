-- Undoes 20270503_pool_kinds.sql. Put the site and the bot back first.
-- It stops when a league's draft pool is several types: change that league's draft pool first, or picks would be refused.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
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

-- Nobody can save one between this check and the end.
lock table public.leagues in share row exclusive mode;
do $$ begin
    if exists (select 1 from public.leagues where '+' || pool_limit like '%+any:%') then
        raise exception 'A league has a draft pool of several types. Nothing was changed.';
    end if;
end $$;

select pg_temp.edit('public.guard_every_team()', $a$doesn''t work with only some types of gymnasts,$a$,
$b$doesn''t work with freshmen only,$b$);
select pg_temp.edit('public.guard_every_team()', $a$if public.pool_has(new.pool_limit, 'freshmen') or '+' || new.pool_limit like '%+any:%' or$a$,
$b$if public.pool_has(new.pool_limit, 'freshmen') or$b$);
select pg_temp.edit('public.theme_ok(text)', $a$(x not in ('one_per_school', 'leftovers') and x not like 'any:%' and$a$,
$b$(x not in ('one_per_school', 'leftovers') and$b$);
select pg_temp.edit('public.pool_limit_ok(text)', $a$case when x like 'any:%' then
                   -- Each type once, and only freshmen is 'freshmen'.
                   x <> 'any:freshmen' and (select count(*) > 0 and count(*) = count(distinct k)
                                                   and bool_and(k in ('freshmen', 'class:SO', 'class:JR', 'class:SR', 'class:5TH', 'events:4', 'events:3', 'events:2', 'events:1', 'transfers', 'abroad', 'elite'))
                                              from unnest(string_to_array(substr(x, 5), ',')) k)
               when x like 'only:%' then$a$,
$b$case when x like 'only:%' then$b$);
select pg_temp.edit('public.pool_limit_ok(text)', $a$count(*) filter (where x like 'only:%') <= 1 and count(*) filter (where x like 'any:%' or x = 'freshmen') <= 1$a$,
$b$count(*) filter (where x like 'only:%') <= 1$b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$       -- One of these is enough.
       and (s.kinds = '{}'
            or case regexp_replace(upper(g.class_year), '^R-', '') when 'FR' then 'freshmen' else 'class:' || regexp_replace(upper(g.class_year), '^R-', '') end = any (s.kinds)
            or 'events:' || num_nonnulls(g.vault_avg, g.bars_avg, g.beam_avg, g.floor_avg) = any (s.kinds)
            or 'transfers' = any (s.kinds) and g.id in (select t.gymnast_id from public.gymnast_transfers t)
            or 'abroad' = any (s.kinds) and g.id in (select f.gymnast_id from public.gymnast_facts f where f.home_state is null and f.home_country is not null)
            or 'elite' = any (s.kinds) and g.id in (select f.gymnast_id from public.gymnast_facts f where f.elite))
       and (not s.injured or g.injury_status <> 'healthy')$a$,
$b$       and (not s.injured or g.injury_status <> 'healthy')$b$);
select pg_temp.edit('public.pool_gymnasts(text)', $a$               array(select k from unnest(x) y, unnest(string_to_array(substr(y, 5), ',')) k where y like 'any:%') as kinds,
               coalesce('transfers' = any (x), false) as transfers,$a$,
$b$               coalesce('transfers' = any (x), false) as transfers,$b$);

commit;
