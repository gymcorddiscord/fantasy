-- The "under construction" switch. Off until a site admin turns it on from the Admin page.
-- While it's on:
--   * everyone but site admins sees a message instead of the site (the site asks site_status())
--   * the database refuses players' changes to leagues, teams, lineups, claims and drafts
--   * running live drafts are paused, and the timed waivers, autodrafts, draft picks and team removals wait
-- Lineups still lock at their usual time, and scores keep loading.
set local lock_timeout = '3s';

create table public.site_switch (
    id         smallint primary key default 1 check (id = 1),
    closed     boolean not null default false,
    message    text not null default '' check (char_length(message) <= 240),
    changed_at timestamptz not null default now(),
    changed_by uuid references auth.users (id) on delete set null
);
insert into public.site_switch default values;
alter table public.site_switch enable row level security;
revoke all on public.site_switch from public, anon, authenticated;

create function public.site_is_closed()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce((select closed from public.site_switch where id = 1), false)
$function$;

-- Asked once by every page load, logged in or not.
create function public.site_status()
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select jsonb_build_object('closed', closed, 'message', message) from public.site_switch where id = 1
$function$;

create function public.site_closed_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    -- Scheduled jobs and the server functions have no signed-in person, so they always pass.
    if auth.uid() is not null and public.site_is_closed() and not public.is_admin(auth.uid()) then
        raise exception 'Gymcord Fantasy is closed for an update, so that wasn''t saved. Try again when we''re back.' using errcode = 'check_violation';
    end if;
    return null;
end $function$;

do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'roster_gymnasts', 'lineup_selections', 'draft_list_entries', 'waiver_claims', 'trade_requests', 'live_drafts'] loop
        execute format('create trigger site_closed_guard before insert or update or delete on public.%I for each statement execute function public.site_closed_guard()', t);
    end loop;
end $$;

create function public.set_site_closed(p_closed boolean, p_message text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_was boolean;
    r record;
begin
    if auth.uid() is null or not public.is_admin(auth.uid()) then
        raise exception 'Only a site admin can do that' using errcode = '42501';
    end if;
    select closed into v_was from public.site_switch where id = 1 for update;
    update public.site_switch
       set closed = p_closed, message = coalesce(btrim(p_message), message), changed_at = now(), changed_by = auth.uid()
     where id = 1;
    if v_was is distinct from p_closed then
        -- Both ways: one that was just starting as the site closed would otherwise run on when it opens.
        -- Nobody loses a turn. Any player can tap Resume, and the team that's up gets a full clock.
        for r in select league_id from public.live_drafts where phase = 'live' and paused_ms is null order by league_id loop
            perform 1 from public.leagues where id = r.league_id for no key update;
            update public.live_drafts
               set paused_ms = seconds * 1000, turn_ends_at = null, auto_at = null, auto_paused = true
             where league_id = r.league_id and phase = 'live' and paused_ms is null;
        end loop;
    end if;
    return public.site_status();
end $function$;

revoke all on function public.site_is_closed(), public.site_status(), public.site_closed_guard(), public.set_site_closed(boolean, text) from public, anon, authenticated;
grant execute on function public.site_status() to anon, authenticated;
grant execute on function public.set_site_closed(boolean, text) to authenticated;

-- The timed jobs wait while the site is closed, and catch up on their first run after it opens.
select cron.schedule('gymcord-waivers', '*/5 * * * *', 'select public.process_due_waivers() where not public.site_is_closed()');
select cron.schedule('gymcord-autodraft', '*/5 * * * *', 'select public.process_due_autodrafts() where not public.site_is_closed()');
select cron.schedule('gymcord-live-drafts', '* * * * *', 'select public.process_live_drafts() where not public.site_is_closed()');
select cron.schedule('gymcord-inactive-teams', '10 * * * *', 'select public.process_inactive_teams() where not public.site_is_closed()');
notify pgrst, 'reload schema';
