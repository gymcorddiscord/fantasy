-- The site owner can delete any league from the Admin page. Hosts still delete their own.
-- One person, by account. Making someone a site admin later doesn't give them this.
-- Run this before the site update and the bot update. Sites without the update keep working.
begin;
set local lock_timeout = '3s';

create table public.site_owner (
    id      smallint primary key default 1 check (id = 1),
    user_id uuid not null references auth.users (id) on delete cascade
);
alter table public.site_owner enable row level security;
revoke all on public.site_owner from public, anon, authenticated;

do $$ begin
    if (select count(*) from public.profiles where role = 'admin') > 1 then
        raise exception 'There is more than one site admin. Say which one owns the site. Nothing was changed.';
    end if;
end $$;
insert into public.site_owner (user_id) select id from public.profiles where role = 'admin';

-- For the functions here and the Discord bot. Browsers can't ask who the owner is.
create function public.is_site_owner(p_user uuid) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select exists (select 1 from public.site_owner where user_id = p_user) and public.is_admin(p_user)
$function$;

-- What the Admin page asks, only about yourself.
create function public.am_i_site_owner() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(public.is_site_owner(auth.uid()), false)
$function$;

create function public.owner_leagues()
returns table (id bigint, name text, host_name text, teams integer, created_at timestamptz, drafting boolean, posted boolean, mine boolean, test_league boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if not public.am_i_site_owner() then
        raise exception 'Only the site owner can do that' using errcode = '42501';
    end if;
    return query
        select l.id, l.name::text, p.display_name::text,
               (select count(*)::int from public.league_members m where m.league_id = l.id and m.is_playing),
               l.created_at::timestamptz,
               exists (select 1 from public.live_drafts d where d.league_id = l.id and d.phase = 'live'),
               exists (select 1 from public.league_discord d where d.league_id = l.id and d.post_message_id is not null),
               l.commissioner_id = auth.uid(),
               exists (select 1 from public.qa_accounts q where q.user_id = l.commissioner_id)
          from public.leagues l
          left join public.profiles p on p.id = l.commissioner_id
         order by l.created_at desc, l.id desc;
end $function$;

-- As before, except that being a site admin isn't enough any more: it takes the league's host or the site owner.
create or replace function public.delete_league(p_league bigint, p_name text) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare l public.leagues;
begin
    l := public.league_for_host(p_league, 'delete the league');
    if l.commissioner_id is distinct from auth.uid() and not public.am_i_site_owner() then
        raise exception 'Only the league host can do that' using errcode = '42501';
    elsif lower(btrim(coalesce(p_name, ''))) <> lower(btrim(l.name)) then
        raise exception 'That isn''t the league''s name' using errcode = 'check_violation';
    elsif exists (select 1 from public.league_discord where league_id = p_league and post_message_id is not null) then
        raise exception 'This league is still posted on Discord. Take the post down first.' using errcode = 'check_violation';
    end if;
    perform league_backups.take(p_league);
    -- Teams first: the roster rules allow a roster to go when its team is gone.
    delete from public.league_members where league_id = p_league;
    delete from public.leagues where id = p_league;
end $function$;

-- The same for handing over a league. Otherwise a site admin could make themselves the host first, then delete it.
do $do$
declare
    v text := pg_get_functiondef('public.hand_over_league(bigint)'::regprocedure);
    v_from text := $t$l := public.league_for_host(m.league_id, 'hand over the league');$t$;
begin
    if length(v) - length(replace(v, v_from, '')) <> length(v_from) then
        raise exception 'hand_over_league has changed. Check it, then update this file.';
    end if;
    execute replace(v, v_from, $t$l := public.league_for_host(m.league_id, 'hand over the league');
    if l.commissioner_id is distinct from auth.uid() and not public.am_i_site_owner() then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;$t$);
end $do$;

revoke all on function public.is_site_owner(uuid), public.am_i_site_owner(), public.owner_leagues() from public, anon, authenticated;
grant execute on function public.is_site_owner(uuid) to service_role;
grant execute on function public.am_i_site_owner(), public.owner_leagues() to authenticated;
notify pgrst, 'reload schema';
commit;
