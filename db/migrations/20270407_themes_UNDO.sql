-- Takes back 20270407_themes.sql. Undo 20270408_every_team.sql first.
begin;
set local lock_timeout = '3s';
do $$ begin
    if to_regclass('public.every_team_lists') is not null then raise exception 'Undo 20270408_every_team.sql first. Nothing was changed.'; end if;
end $$;
CREATE OR REPLACE FUNCTION public.pool_gymnasts(p_limit text)
 RETURNS TABLE(id bigint)
 LANGUAGE sql
 STABLE
AS $function$
    with parts as materialized (select string_to_array(p_limit, '+') as x),
    schools as materialized (
        select array(select t.id from public.ncaa_teams t
                      where 'conference:' || t.conference = any (x) or 'division:' || replace(t.division, 'Div ', '') = any (x) or 'school:' || t.short_name = any (x)) as ids,
               coalesce('freshmen' = any (x), false) as freshmen,
               not exists (select 1 from unnest(x) y where y like 'conference:%' or y like 'division:%' or y like 'school:%') as every_school,
               not exists (select 1 from unnest(x) y where y like 'only:%') as no_list,
               (select string_to_array(substr(y, 6), ',')::bigint[] from unnest(x) y where y ~ '^only:[0-9]{1,9}(,[0-9]{1,9})*$' limit 1) as listed
          from parts)
    select g.id from public.gymnasts g, schools s
     where (s.every_school or g.ncaa_team_id = any (s.ids))
       and (s.no_list or g.id = any (s.listed))
        -- A redshirt counts with her class, like the class filter on the site.
       and (not s.freshmen or g.class_year ~* '^(R-)?FR$')
$function$;
drop trigger gymnasts_note_injury on public.gymnasts;
drop function public.note_injury(), public.injured_since(timestamptz), public.theme_gymnasts(text[]), public.theme_ok(text);
drop table public.gymnast_transfers, public.gymnast_injuries;
notify pgrst, 'reload schema';
commit;
