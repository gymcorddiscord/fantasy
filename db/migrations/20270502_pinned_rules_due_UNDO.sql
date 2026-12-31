-- Put the bot's earlier version back first. Then this.
select cron.unschedule('gymcord-pinned-rules') where exists (select 1 from cron.job where jobname = 'gymcord-pinned-rules');
drop function public.pinned_rules_due();
