-- Hard mode: a league that drafts on the site can hide gymnasts' stats on its draft pages until the draft ends.
-- leagues.hard_mode is off for every existing league. The site does the hiding. The database keeps the setting,
-- and stops the drafts from picking by average for someone with no list, which would give the stats away.
begin;

alter table public.leagues add column hard_mode boolean not null default false,
    add constraint leagues_hard_mode_drafts_here check (not hard_mode or draft_style in ('autodraft', 'live'));
-- Browsers read leagues column by column (the invite code is hidden), so each new column needs its own grant.
grant select (hard_mode) on public.leagues to anon, authenticated;
grant insert (hard_mode) on public.leagues to authenticated;

create function public.guard_hard_mode() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if new.hard_mode is distinct from old.hard_mode
       and (new.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = new.id and phase <> 'lobby')) then
        raise exception 'The draft has started, so hard mode can''t change' using errcode = 'check_violation';
    end if;
    return new;
end $function$;
create trigger leagues_hard_mode before update of hard_mode on public.leagues for each row execute function public.guard_hard_mode();
revoke all on function public.guard_hard_mode() from public, anon, authenticated;

-- Replaces one piece of a function as it is now, and stops everything if that piece isn't there exactly once.
create or replace function pg_temp.hard_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

-- With nobody left on a team's list, healthy gymnasts still come first, then anyone at random.
select pg_temp.hard_edit(f, 'g.season_average desc nulls last,', 'case when (select hard_mode from public.leagues where id = p_league) then random() end, g.season_average desc nulls last,')
  from unnest(array['public.run_autodraft_internal(bigint)', 'public.live_draft_autopick(bigint)']::regprocedure[]) f;

-- League settings can change it, and League History says so.
select pg_temp.hard_edit('public.update_league_settings(bigint, jsonb)', '        trade_mode = coalesce(p_patch->>''trade_mode'', trade_mode),', '        hard_mode = coalesce((p_patch->>''hard_mode'')::boolean, hard_mode),
        trade_mode = coalesce(p_patch->>''trade_mode'', trade_mode),');
select pg_temp.hard_edit('public.log_league_rules()', '''pool_limit'', ''format''', '''pool_limit'', ''hard_mode'', ''format''');
commit;
