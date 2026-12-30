-- Leftover leagues (v0.3.291): before the draft, each player can paste the gymnasts they drafted on another site or in a
-- spreadsheet league. Those leave that player's own draft pool, the same way their other teams here already do.
--   * One list per team. Only its owner can read it. A host who tries to add someone who's on it is turned down, so they can find out that way.
--   * It can change until the draft starts, and only counts for the draft. After it, waivers and trades follow the teams on this site, as before.
--   * It's refused if it could leave the player without anyone to pick on their turn, and dropped at the start of the draft if that's become true since.
-- Run it before the site. Nothing changes until someone saves a list. Undo: 20270417_drafted_elsewhere_UNDO.sql
begin;
set local lock_timeout = '3s'; -- gives up instead of making both sites wait. It can be run again.

create table public.elsewhere_gymnasts (
    league_member_id bigint primary key references public.league_members (id) on delete cascade,
    league_id        bigint not null references public.leagues (id) on delete cascade,
    user_id          uuid not null references auth.users (id) on delete cascade, -- a team that gets a new player doesn't get the old one's list
    gymnast_ids      bigint[] not null check (cardinality(gymnast_ids) between 1 and 1500),
    updated_at       timestamptz not null default now()
);
create index elsewhere_gymnasts_league on public.elsewhere_gymnasts (league_id);
create index elsewhere_gymnasts_user on public.elsewhere_gymnasts (user_id);
alter table public.elsewhere_gymnasts enable row level security;
revoke all on public.elsewhere_gymnasts from public, anon, authenticated;
grant all on public.elsewhere_gymnasts to service_role;
grant select on public.elsewhere_gymnasts to authenticated;
create policy "Only the player reads their own" on public.elsewhere_gymnasts for select to authenticated using (user_id = (select auth.uid()));
create policy "Only signed-in members can read" on public.elsewhere_gymnasts as restrictive for select to anon, authenticated using ((select public.may_read_leagues()));
create trigger site_closed_guard before insert or update or delete on public.elsewhere_gymnasts for each statement execute function public.site_closed_guard();
create trigger members_only_guard before insert or update or delete on public.elsewhere_gymnasts for each statement execute function public.members_only_guard();
create trigger test_date_write_guard before insert or update or delete on public.elsewhere_gymnasts for each row execute function public.test_date_write_guard();

-- Every pick, by hand or by the site, already goes by this.
create or replace function public.leftover_taken(p_member bigint)
returns table (id bigint) language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select o.id from public.other_teams_gymnasts(p_member) o
     where exists (select 1 from public.league_members m join public.leagues l on l.id = m.league_id
                    where m.id = p_member and public.pool_has(l.pool_limit, 'leftovers'))
    union
    select unnest(e.gymnast_ids)
      from public.elsewhere_gymnasts e
      join public.league_members m on m.id = e.league_member_id and m.user_id = e.user_id
      join public.leagues l on l.id = m.league_id
     where m.id = p_member and l.autodraft_completed_at is null and public.pool_has(l.pool_limit, 'leftovers')
$function$;

-- Why a player's list leaves too few gymnasts, or null when it's fine. Even if everyone else picks from this player's pool, there has to be someone left on their last turn.
create function public.elsewhere_problem(p_member bigint, p_teams int) returns text
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues;
    v_left int;
begin
    select x.* into l from public.leagues x join public.league_members m on m.league_id = x.id where m.id = p_member;
    if public.pool_has(l.pool_limit, 'one_per_school') then
        select count(*) into v_left from (
            select 1 from public.gymnasts g
             where g.active and g.ncaa_team_id is not null and g.id in (select p.id from public.pool_gymnasts(l.pool_limit) p)
               and g.id not in (select o.id from public.leftover_taken(p_member) o)
             group by g.ncaa_team_id having count(*) >= p_teams) x;
        if v_left < l.roster_size then
            return 'With those hidden, there might not be enough schools left for your team. Paste fewer names.';
        end if;
    end if;
    select count(*) into v_left from public.gymnasts g
     where g.active and g.id in (select p.id from public.pool_gymnasts(l.pool_limit) p) and g.id not in (select o.id from public.leftover_taken(p_member) o);
    if v_left < p_teams * l.roster_size then
        return format('With those hidden, your draft pool has %s gymnasts. A league of %s teams needs %s, so paste fewer names.', v_left, p_teams, p_teams * l.roster_size);
    end if;
    return null;
end $function$;

-- When a draft starts: the host may have made the pool smaller since, or more teams joined. A list that would now leave its player short is dropped.
create function public.drop_long_elsewhere_lists(p_league bigint) returns void
language sql security definer set search_path to 'public', 'pg_temp' as $function$
    delete from public.elsewhere_gymnasts e
     where e.league_id = p_league and exists (select 1 from public.leagues l where l.id = p_league and public.pool_has(l.pool_limit, 'leftovers'))
       and public.elsewhere_problem(e.league_member_id, (select count(*)::int from public.league_members where league_id = p_league and is_playing)) is not null
$function$;
revoke all on function public.elsewhere_problem(bigint, int), public.drop_long_elsewhere_lists(bigint) from public, anon, authenticated;

-- Saves the whole list. An empty one takes it away. Answers with how many are on it.
create function public.save_elsewhere_gymnasts(p_member bigint, p_gymnasts bigint[]) returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    m public.league_members;
    l public.leagues;
    v_ids bigint[];
    v_before bigint[];
    v_problem text;
begin
    select * into m from public.league_members where id = p_member and user_id = auth.uid() and is_playing;
    if m.id is null then
        raise exception 'That isn''t your team' using errcode = '42501';
    end if;
    if cardinality(p_gymnasts) > 3000 then
        raise exception 'That''s more gymnasts than there are' using errcode = 'check_violation';
    end if;
    -- Starting the draft locks the league too, so a list can't change under it.
    select * into l from public.leagues where id = m.league_id for no key update;
    if not public.pool_has(l.pool_limit, 'leftovers') then
        raise exception 'This isn''t a leftover league' using errcode = 'check_violation';
    elsif l.draft_style not in ('autodraft', 'live') then
        raise exception 'This league drafts somewhere else' using errcode = 'check_violation';
    elsif l.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = l.id and phase <> 'lobby') then
        raise exception 'The draft has started, so this list can''t change' using errcode = 'check_violation';
    end if;
    select coalesce(array_agg(g.id order by g.id), '{}') into v_ids from public.gymnasts g where g.id = any (p_gymnasts) and g.active;
    if cardinality(v_ids) = 0 then
        delete from public.elsewhere_gymnasts where league_member_id = m.id;
        return 0;
    end if;
    select gymnast_ids into v_before from public.elsewhere_gymnasts where league_member_id = m.id and user_id = m.user_id;
    if cardinality(v_ids) > 1500 then
        raise exception 'That''s too many gymnasts to hide' using errcode = 'check_violation';
    end if;
    insert into public.elsewhere_gymnasts (league_member_id, league_id, user_id, gymnast_ids) values (m.id, l.id, m.user_id, v_ids)
    on conflict (league_member_id) do update set user_id = excluded.user_id, gymnast_ids = excluded.gymnast_ids, updated_at = now();
    -- Taking names off is always fine.
    if v_ids <@ coalesce(v_before, '{}') then
        return cardinality(v_ids);
    end if;
    select public.elsewhere_problem(m.id, greatest(count(*), l.max_teams)::int) into v_problem from public.league_members where league_id = l.id and is_playing;
    if v_problem is not null then
        raise exception '%', v_problem using errcode = 'check_violation';
    end if;
    return cardinality(v_ids);
end $function$;
revoke all on function public.save_elsewhere_gymnasts(bigint, bigint[]) from public, anon;
grant execute on function public.save_elsewhere_gymnasts(bigint, bigint[]) to authenticated;

-- Both kinds of draft check the lists first. The nightly copies include them, added at the start of each list so it doesn't matter which other update goes first.
do $$
declare
    v text;
    x record;
begin
    for x in select * from (values
        ('public.run_autodraft_internal(bigint)', $a$    perform public.settle_groups(p_league);
$a$, $b$    perform public.settle_groups(p_league);
    perform public.drop_long_elsewhere_lists(p_league);
$b$),
        ('public.live_draft_begin(bigint)', $a$    perform public.settle_groups(p_league);
$a$, $b$    perform public.settle_groups(p_league);
    perform public.drop_long_elsewhere_lists(p_league);
$b$),
        ('league_backups.tables()', $a$(1, 'leagues', 'id = $1'),$a$, $b$(1, 'leagues', 'id = $1'),
           (40, 'elsewhere_gymnasts', 'league_id = $1'),$b$),
        ('league_backups.restore(bigint, timestamp with time zone)', $a$in ('roster_gymnasts', $a$, $b$in ('roster_gymnasts', 'elsewhere_gymnasts', $b$)
    ) as t(fn, was, becomes) loop
        v := pg_get_functiondef(x.fn::regprocedure);
        if length(v) - length(replace(v, x.was, '')) <> length(x.was) then
            raise exception '% has changed. Check it, then update this file.', x.fn;
        end if;
        execute replace(v, x.was, x.becomes);
    end loop;
end $$;
notify pgrst, 'reload schema';
commit;
