-- The practice week and the dropped lowest week are one setting, and a league keeps what it was created with.
-- Changing it moves everyone's season total, so a league host can't.
-- Safe before the site update: a site that still has the switch shows this message.
-- Slow drafts don't count. The check reads "slow" this way because the live site's test database doesn't have that column yet.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts d where phase = 'live' and paused_ms is null and to_jsonb(d) ->> 'slow' is distinct from 'true') then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

create function public.guard_practice_and_drop() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    -- An empty setting, as in an old league copy, means on. Without a login it's a repair, not a host.
    if auth.uid() is not null and coalesce(new.practice_and_drop, true) <> coalesce(old.practice_and_drop, true) then
        raise exception 'The practice week and dropped lowest week can''t change after a league is created' using errcode = 'check_violation';
    end if;
    return new;
end $function$;
revoke all on function public.guard_practice_and_drop() from public, anon, authenticated;
create trigger leagues_practice_and_drop before update of practice_and_drop on public.leagues
    for each row execute function public.guard_practice_and_drop();
commit;
