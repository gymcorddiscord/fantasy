-- Takes back 20270402_draft_watch.sql. Every spec link stops working. Put the site back first, and run this at a quiet time, or the host's button and the watch page show an error.
begin;
set local lock_timeout = '3s';
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$
        'watch', exists (select 1 from public.draft_watch_links k where k.league_id = l.id),$a$, '');
select pg_temp.edit('public.live_draft_sync(bigint, integer, integer, boolean)',
$b$    if not exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid()) and not public.is_commissioner(p_league) then
        raise exception 'You''re not in this league' using errcode = '42501';
    end if;
$b$, '');
drop function public.draft_watch(text, int, int), public.set_draft_watch_link(bigint, boolean), public.draft_watch_link(bigint);
drop table public.draft_watch_links, public.draft_watch_settings;
notify pgrst, 'reload schema';
commit;
