-- Only to stop the posts: update public.discord_settings set reminders_on = false; That needs none of this.
-- Take the reminder out of the discord-league function first, and keep everything else that's in it.
select cron.unschedule('gymcord-lineup-reminder') where exists (select 1 from cron.job where jobname = 'gymcord-lineup-reminder');
drop function public.lineup_reminder_claim();
drop function public.lineup_reminder_sent(int, int);
drop function public.lineup_reminder_not_sent(int, int);
drop function public.lineup_reminder_due();
drop table public.lineup_reminders;
alter table public.discord_settings drop column reminders_on, drop column reminder_try;
notify pgrst, 'reload schema';
