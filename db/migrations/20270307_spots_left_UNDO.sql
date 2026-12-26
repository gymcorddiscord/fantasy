-- Messages that are up stay up. First stop new ones: update public.discord_settings set spots_left_on = false;
-- Then wait until none are up: select count(*) from public.league_discord where spots_message_id is not null;
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        perform cron.unschedule(jobid) from cron.job where jobname = 'gymcord-spots-left';
    end if;
end $$;
create or replace function public.discord_begin_sync(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    update public.league_discord set busy_since = now()
     where league_id = p_league and (busy_since is null or busy_since <= now() - interval '1 minute')
       and (channel_id is not null or post_message_id is not null);
    if not found then return null; end if;
    return public.discord_league_state(p_league);
end
$function$;
drop function public.spots_left_claim(), public.spots_left_due(), public.spots_left_saved(bigint, text);
alter table public.league_discord drop column spots_for, drop column spots_claimed_at, drop column spots_tries, drop column spots_sent, drop column spots_message_id;
alter table public.discord_settings drop column spots_left_on;
commit;
