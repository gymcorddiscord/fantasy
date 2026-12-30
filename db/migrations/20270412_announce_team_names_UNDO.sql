-- Put the bot's earlier version back first. Then this.
do $$ begin
    if to_regclass('cron.job') is not null then
        perform cron.alter_job(jobid, '*/5 * * * *') from cron.job where jobname = 'gymcord-discord-posts';
    end if;
end $$;
create or replace function public.discord_overdue()
 returns setof bigint
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
    select d.league_id from public.league_discord d join public.leagues l on l.id = d.league_id
     where d.post_message_id is not null
       and (l.autodraft_completed_at is not null or public.discord_draft_time(l, d.draft_at) <= now())
     limit 5
$function$;
drop function if exists public.discord_new_names(bigint);
update public.league_discord set announced = null; -- so putting the update back later doesn't announce old news
-- discord_save and the announced column can stay: the earlier bot never sends or reads it.
