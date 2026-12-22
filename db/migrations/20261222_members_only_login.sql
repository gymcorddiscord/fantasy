-- Only people in the Gymcord Discord server can use the parts of the site that need a login.
--   * membership_settings: one row. Separate switches for the live site and the test site:
--       off    nothing is checked
--       watch  everyone is checked and the answer is saved, but nobody is kept out
--       on     people Discord says aren't in the server are kept out
--   * discord_membership: the last answer for each person. Written only by the server function
--     (supabase/functions/membership), never by a browser.
--   * my_access(): what the site asks after login.
--   * members_only_guard: refuses changes to leagues and teams from people who are kept out, so
--     skipping the page in the browser doesn't help. Attached by 20261222_members_only_login_guard.sql.
--
-- Someone is kept out only after a clear "not in the server" from Discord. No answer (Discord or the
-- bot is down, or they haven't been checked yet) never keeps anyone out.
-- Undo: 20261222_members_only_login_UNDO.sql. To let everyone back in at once:
--   update public.membership_settings set live_mode = 'off', test_mode = 'off';

create table if not exists public.membership_settings (
    id          int primary key default 1 check (id = 1),
    live_mode   text not null default 'off' check (live_mode in ('off', 'watch', 'on')),
    test_mode   text not null default 'off' check (test_mode in ('off', 'watch', 'on')),
    recheck     interval not null default interval '6 hours'
);
insert into public.membership_settings (id) values (1) on conflict do nothing;

create table if not exists public.discord_membership (
    user_id     uuid primary key references auth.users(id) on delete cascade,
    is_member   boolean,        -- null: no answer from Discord yet
    checked_at  timestamptz,    -- last clear answer
    tried_at    timestamptz,    -- last attempt, answered or not
    override    text check (override in ('allow', 'block'))  -- set by hand; wins over Discord
);
alter table public.membership_settings enable row level security;
alter table public.discord_membership enable row level security;
revoke all on public.membership_settings, public.discord_membership from public, anon, authenticated;
grant all on public.membership_settings, public.discord_membership to service_role;

-- The test site sends a header. It can only make the rule stricter, so sending it to get around the live rule does nothing.
create or replace function public.membership_mode()
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case
        when s.live_mode = 'on' or (t.test and s.test_mode = 'on') then 'on'
        when s.live_mode = 'watch' or (t.test and s.test_mode = 'watch') then 'watch'
        else 'off' end
      from public.membership_settings s,
           (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test' as test) t
     where s.id = 1
$function$;

create or replace function public.is_outsider(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case
        when p_user is null then false
        when m.override is not null then m.override = 'block'
        when exists (select 1 from public.profiles where id = p_user and role = 'admin')
          or exists (select 1 from public.qa_accounts where user_id = p_user) then false
        -- Everyone logs in with Discord, so an account without it didn't come through the site.
        when not exists (select 1 from auth.identities where user_id = p_user and provider = 'discord') then true
        else coalesce(not m.is_member, false) end
      from (select 1) one left join public.discord_membership m on m.user_id = p_user
$function$;

-- For the signed-in person: are they kept out, and is it time to ask Discord again?
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when x.mode = 'off' then jsonb_build_object('mode', 'off', 'out', false) else jsonb_build_object(
        'mode', x.mode,
        'out', x.mode = 'on' and public.is_outsider(auth.uid()),
        'checked', m.checked_at is not null,
        'due', m.checked_at is null or not m.is_member or m.checked_at < now() - s.recheck) end
      from (select public.membership_mode() as mode) x
      join public.membership_settings s on s.id = 1
      left join public.discord_membership m on m.user_id = auth.uid()
$function$;

create or replace function public.members_only_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    -- Scheduled jobs and the server functions have no signed-in person, so they always pass.
    if auth.uid() is not null and public.membership_mode() = 'on' and public.is_outsider(auth.uid()) then
        raise exception 'Gymcord Fantasy is only for members of the Gymcord Discord' using errcode = '42501';
    end if;
    return null;
end $function$;

-- Picks who to ask Discord about, and marks them as tried so two runs don't ask twice.
-- One person: whenever they ask, at most every 3 seconds. Nobody named: whoever is due, oldest first.
create or replace function public.membership_claim(p_user uuid default null, p_limit int default 25)
returns table (user_id uuid, discord_id text) language sql volatile security definer set search_path to 'public', 'pg_temp' as $function$
    with due as (
        select i.user_id, i.provider_id
          from auth.identities i
          join public.membership_settings s on s.id = 1 and (s.live_mode <> 'off' or s.test_mode <> 'off')
          left join public.discord_membership m on m.user_id = i.user_id
         where i.provider = 'discord'
           and case when p_user is not null
                    then i.user_id = p_user and coalesce(m.tried_at < now() - interval '3 seconds', true)
                    else coalesce(m.checked_at < now() - s.recheck, true) and coalesce(m.tried_at < now() - interval '10 minutes', true) end
         order by m.tried_at nulls first
         limit p_limit
    ), claimed as (
        insert into public.discord_membership as d (user_id, tried_at) select due.user_id, now() from due
        on conflict on constraint discord_membership_pkey do update set tried_at = now()
        returning d.user_id
    )
    select due.user_id, due.provider_id from due join claimed using (user_id)
$function$;

create or replace function public.membership_save(p_user uuid, p_is_member boolean)
returns void language sql volatile security definer set search_path to 'public', 'pg_temp' as $function$
    update public.discord_membership set is_member = p_is_member, checked_at = now() where user_id = p_user and p_is_member is not null
$function$;

revoke all on function public.membership_mode(), public.is_outsider(uuid), public.my_access(), public.members_only_guard(),
    public.membership_claim(uuid, int), public.membership_save(uuid, boolean) from public, anon, authenticated;
grant execute on function public.my_access() to authenticated;
grant execute on function public.membership_claim(uuid, int), public.membership_save(uuid, boolean) to service_role;
