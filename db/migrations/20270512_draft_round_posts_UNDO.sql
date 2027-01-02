-- Undoes 20270512_draft_round_posts.sql and its schedule. First put back the sites and the bot from before v0.3.354: those sites don't read leagues.post_picks.
begin;
set local lock_timeout = '3s';
select cron.unschedule(jobname) from cron.job where jobname = 'gymcord-draft-rounds';
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$
        post_picks = coalesce((p_patch->>'post_picks')::boolean, post_picks),$a$, '');
select pg_temp.edit('public.log_league_rules()', $a$'hard_mode', 'post_picks',$a$, $b$'hard_mode',$b$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $a$told_undos = null, told_at = null,$a$, $b$told_undos = null,$b$);
drop function public.live_draft_rounds_not_said(bigint, jsonb, int);
drop function public.live_draft_rounds_said(bigint, int);
drop function public.live_draft_rounds_claim(bigint);
drop function public.live_draft_rounds_due();
drop function public.live_draft_round_changed(public.live_drafts);
alter table public.live_drafts drop column told_at;
alter table public.leagues drop column post_picks;
commit;
