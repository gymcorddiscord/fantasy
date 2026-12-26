-- Only to stop the reminders: update public.discord_settings set draft_reminders_on = false; That needs none of this.
-- Take the draft reminder out of the discord-league function first, and keep everything else that's in it.
begin;
set local lock_timeout = '3s';
select cron.unschedule('gymcord-draft-reminders') where exists (select 1 from cron.job where jobname = 'gymcord-draft-reminders');
drop function public.draft_reminder_gone(bigint, text);
drop function public.draft_reminder_sent(bigint, timestamptz, text);
drop function public.draft_reminders_claim();
drop function public.draft_reminders_due();
drop function public.draft_reminder_at(timestamptz, timestamptz);
alter table public.league_discord drop column draft_reminder_for, drop column draft_reminder_claimed_at, drop column draft_reminder_tries,
    drop column draft_reminder_message_id, drop column draft_reminders_sent;
alter table public.discord_settings drop column draft_reminders_on;
notify pgrst, 'reload schema';
commit;
