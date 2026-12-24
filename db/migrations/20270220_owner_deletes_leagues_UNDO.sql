-- Undoes 20270220_owner_deletes_leagues.sql. Put the site and the bot back first.
begin;
set local lock_timeout = '3s';
create or replace function public.delete_league(p_league bigint, p_name text) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare l public.leagues;
begin
    l := public.league_for_host(p_league, 'delete the league');
    if lower(btrim(coalesce(p_name, ''))) <> lower(btrim(l.name)) then
        raise exception 'That isn''t the league''s name' using errcode = 'check_violation';
    elsif exists (select 1 from public.league_discord where league_id = p_league and post_message_id is not null) then
        raise exception 'This league is still posted on Discord. Take the post down first.' using errcode = 'check_violation';
    end if;
    perform league_backups.take(p_league);
    -- Teams first: the roster rules allow a roster to go when its team is gone.
    delete from public.league_members where league_id = p_league;
    delete from public.leagues where id = p_league;
end $function$;
do $do$
declare
    v text := pg_get_functiondef('public.hand_over_league(bigint)'::regprocedure);
    v_from text := $t$l := public.league_for_host(m.league_id, 'hand over the league');
    if l.commissioner_id is distinct from auth.uid() and not public.am_i_site_owner() then
        raise exception 'Only the league host can do that' using errcode = '42501';
    end if;$t$;
begin
    if length(v) - length(replace(v, v_from, '')) <> length(v_from) then
        raise exception 'hand_over_league has changed. Check it, then update this file.';
    end if;
    execute replace(v, v_from, $t$l := public.league_for_host(m.league_id, 'hand over the league');$t$);
end $do$;
drop function public.owner_leagues();
drop function public.am_i_site_owner();
drop function public.is_site_owner(uuid);
drop table public.site_owner;
notify pgrst, 'reload schema';
commit;
