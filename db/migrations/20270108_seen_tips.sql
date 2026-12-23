-- Remembers which tips and one-time messages each person has seen, on every device they use.
-- Run this before the site update. Sites without the update keep working.
set local lock_timeout = '3s';

-- Names of tips, oldest first, such as 'lineup-menus' or 'drafted:123'. The site reads it with the profile, which only its owner can see.
alter table public.profiles add column seen_tips text[] not null default '{}';

-- Adds to your own list. Names that aren't in the right form are skipped, and only the newest 1,000 are kept.
create function public.mark_tips_seen(p_tips text[]) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_tips text[] := array(select distinct t from unnest(p_tips[1:1000]) t where t ~ '^[a-z0-9-]{1,40}(:[a-z0-9.-]{1,40})?$');
begin
    update public.profiles p
       set seen_tips = (select a[greatest(1, cardinality(a) - 999):]
                          from (select p.seen_tips || array(select t from unnest(v_tips) t where t <> all (p.seen_tips)) as a) both_lists)
     where p.id = auth.uid() and not p.seen_tips @> v_tips;
end $function$;
revoke all on function public.mark_tips_seen(text[]) from public, anon;
grant execute on function public.mark_tips_seen(text[]) to authenticated;
notify pgrst, 'reload schema';
