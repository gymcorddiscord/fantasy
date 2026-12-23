-- For leagues that drafted somewhere else, sometimes years ahead: some picks never end up on a college roster.
-- When the host turns this on, every open roster spot counts as a "Placeholder" and rosters are locked. Existing leagues don't change.
-- A placeholder isn't a row anywhere, only the gap between a team's gymnasts and the league's roster size. So a team can have
-- several, and none can reach a lineup, the draft pool, stats or averages. If the host adds a gymnast, she takes a placeholder's spot.
-- Run this before the site update. Sites without the update keep working.
-- It edits the current versions of two functions by text, and stops without changing anything if one of them is different.
begin;
set local lock_timeout = '3s';

alter table public.leagues add column placeholders boolean;   -- Null means off, so league copies from before this still restore.
grant select (placeholders) on public.leagues to anon, authenticated;

create function pg_temp.lock_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

-- Nobody adds or drops directly while it's on. The host's own moves, waivers and approved trades still work.
select pg_temp.lock_edit('public.enforce_roster_rules()',
    '        if not v_priv and auth.uid() is not null and public.no_trades_locked(new.league_id) then',
    $new$        if not v_priv and auth.uid() is not null and v_league.placeholders then
            raise exception 'The league host locked rosters. Ask them if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.no_trades_locked(new.league_id) then$new$);
select pg_temp.lock_edit('public.enforce_roster_rules()',
    '        if not v_priv and auth.uid() is not null and public.no_trades_locked(old.league_id)',
    $new$        if not v_priv and auth.uid() is not null and exists (select 1 from public.leagues where id = old.league_id and placeholders)
           and exists (select 1 from public.league_members where id = old.league_member_id) then
            raise exception 'The league host locked rosters. Ask them if something needs fixing.' using errcode = 'check_violation';
        end if;
        if not v_priv and auth.uid() is not null and public.no_trades_locked(old.league_id)$new$);

select pg_temp.lock_edit('public.log_league_rules()', '''roster_size'', ', '''roster_size'', ''placeholders'', ');

create function public.set_placeholders(p_league bigint, p_on boolean) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v public.leagues;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can change league settings' using errcode = '42501';
    end if;
    select * into v from public.leagues where id = p_league for update;
    if v.draft_style <> 'previously_drafted' then
        raise exception 'This is only for leagues that draft somewhere else' using errcode = 'check_violation';
    elsif public.rosters_locked() then
        raise exception 'Week 1 has locked, so this can''t change' using errcode = 'check_violation';
    end if;
    update public.leagues set placeholders = coalesce(p_on, false), settings_updated_at = now() where id = p_league;
end $function$;
revoke all on function public.set_placeholders(bigint, boolean) from public, anon, authenticated;
grant execute on function public.set_placeholders(bigint, boolean) to authenticated;
commit;
