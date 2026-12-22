-- A team that sets no lineup for 3 weeks in a row is taken off its league's rosters, so its gymnasts go back to the draft pool.
-- The team keeps its place and past scores in the standings. Only the league host can bring it back.
-- Run this before the site update. Sites without the update keep working.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

alter table public.leagues add column remove_inactive boolean default true;   -- Null means on, so league copies from before this still restore.
grant select (remove_inactive) on public.leagues to anon, authenticated;

-- When the rule last started for a league: the host turned it on, or trades came back. Weeks that locked before that don't count,
-- because nobody was warned about them. Null means it has been on all along.
alter table public.leagues add column inactive_rule_since timestamptz;
create function public.stamp_inactive_rule() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
begin
    if coalesce(new.remove_inactive, true) and new.trade_mode <> 'none'
       and not (coalesce(old.remove_inactive, true) and old.trade_mode <> 'none') then
        new.inactive_rule_since := now();
    end if;
    return new;
end $function$;
create trigger leagues_stamp_inactive_rule before update on public.leagues for each row execute function public.stamp_inactive_rule();

-- Weeks that locked before this went in never count against anyone.
create table public.inactive_team_rule (
    id int primary key default 1 check (id = 1),
    counts_from timestamptz not null default now()
);
insert into public.inactive_team_rule default values;

-- Weeks that don't count, for example because the site was down before the lock.
-- insert into excused_lineup_weeks (season_year, week_number, reason) values (2027, 4, 'Site was down');
create table public.excused_lineup_weeks (
    season_year int not null,
    week_number int not null,
    reason text not null,
    primary key (season_year, week_number)
);

create table public.removed_teams (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint references public.league_members (id) on delete set null,
    user_id uuid not null,
    season_year int not null,
    team_name text not null,
    gymnast_ids bigint[] not null,          -- in roster order
    removed_at timestamptz not null default now(),
    restored_at timestamptz,
    restored_by uuid
);
create unique index removed_teams_open on public.removed_teams (league_id, user_id) where restored_at is null;
create index removed_teams_member on public.removed_teams (league_member_id);

alter table public.inactive_team_rule enable row level security;
alter table public.excused_lineup_weeks enable row level security;
alter table public.removed_teams enable row level security;
revoke all on public.inactive_team_rule, public.excused_lineup_weeks, public.removed_teams from public, anon, authenticated;

-- When the site started warning a team, noted by the hourly check. No team is removed until its warning has been up for 6 days.
create table public.team_warnings (
    league_member_id bigint primary key references public.league_members (id) on delete cascade,
    warned_at timestamptz not null default now()
);
alter table public.team_warnings enable row level security;
revoke all on public.team_warnings from public, anon, authenticated;

create function public.team_is_removed(p_member bigint) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select exists (select 1 from public.removed_teams where league_member_id = p_member and restored_at is null)
$function$;

-- Locked weeks in a row, up to the latest one, with no lineup at all. A week is skipped, and neither counts nor breaks the run, when
-- it was excused, it locked before the team joined or was brought back, before the league had a second team or this rule, or none of the team's gymnasts had a meet.
create function public.missed_lineup_weeks(p_league bigint) returns table (member_id bigint, missed int)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    with season as (select public.current_season() as y),
    locked as materialized (   -- Worked out once, not once per team: much faster.
        select s.y, w, public.lineup_lock_at(s.y, w) as lock_at,
               exists (select 1 from public.excused_lineup_weeks e where e.season_year = s.y and e.week_number = w) as excused
          from season s cross join generate_series(1, 20) w
         where public.lineup_lock_at(s.y, w) <= public.app_now()
           and public.lineup_lock_at(s.y, w) > (select counts_from from public.inactive_team_rule)
           and public.lineup_lock_at(s.y, w) > coalesce((select inactive_rule_since from public.leagues where id = p_league), '-infinity')
           and public.lineup_lock_at(s.y, w) > (select joined_at from public.league_members
                                                 where league_id = p_league and is_playing order by joined_at offset 1 limit 1)
    ),
    weeks as (
        select m.id, l.w,
               exists (select 1 from public.lineup_selections ls
                        where ls.league_member_id = m.id and ls.season_year = l.y and ls.week_number = l.w) as was_set,
               not l.excused and exists (select 1 from public.roster_gymnasts r
                         join public.gymnasts g on g.id = r.gymnast_id
                         join public.ncaa_meet_teams mt on mt.ncaa_team_id = g.ncaa_team_id
                         join public.ncaa_meets n on n.id = mt.meet_id
                        where r.league_member_id = m.id and r.created_at < l.lock_at
                          and n.season_year = l.y and n.week_number = l.w) as could_set
          from public.league_members m cross join locked l
         where m.league_id = p_league and m.is_playing and m.joined_at < l.lock_at
           and l.lock_at > coalesce((select max(restored_at) from public.removed_teams t where t.league_member_id = m.id), '-infinity')
    )
    select m.id, (select count(*)::int from weeks x
                   where x.id = m.id and x.could_set and not x.was_set
                     and x.w > coalesce((select max(y.w) from weeks y where y.id = m.id and y.was_set), 0))
      from public.league_members m where m.league_id = p_league and m.is_playing
$function$;

-- Leagues where removing a team would help someone: trades are allowed and another team is still playing.
create function public.removes_inactive_teams(p_league bigint) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(l.remove_inactive, true) and l.trade_mode <> 'none'
       and (select count(*) from public.league_members m
             where m.league_id = l.id and m.is_playing and not public.team_is_removed(m.id)) >= 2
      from public.leagues l where l.id = p_league
$function$;

create function public.remove_inactive_team(p_member bigint) returns boolean
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v public.league_members;
    v_ids bigint[];
begin
    select * into v from public.league_members where id = p_member;
    if v.id is null then return false; end if;
    -- The same lock waivers, trades and host moves take, so a removal never lands in the middle of one.
    perform 1 from public.leagues where id = v.league_id for update;
    if public.team_is_removed(p_member) then return false; end if;
    select array_agg(gymnast_id order by sort_order nulls last, id) into v_ids from public.roster_gymnasts where league_member_id = p_member;
    if v_ids is null then return false; end if;

    perform public.begin_roster_tx(v.league_id, 'drop', 'Removed after 3 weeks in a row with no lineup');
    delete from public.roster_gymnasts where league_member_id = p_member;
    update public.waiver_claims set status = 'cancelled', result_note = 'Team was removed' where league_member_id = p_member and status = 'pending';
    update public.trade_requests set status = 'cancelled', result_note = 'Team was removed', updated_at = now() where league_member_id = p_member and status = 'pending';
    perform public.end_roster_tx();
    insert into public.removed_teams (league_id, league_member_id, user_id, season_year, team_name, gymnast_ids)
    values (v.league_id, p_member, v.user_id, public.current_season(), v.team_name, v_ids);
    return true;
end $function$;

-- Teams that are warned: 2 or more missed weeks and nothing in for a coming week. A lineup for a coming week means they're back.
create function public.teams_to_warn(p_league bigint) returns table (member_id bigint, missed int)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select x.member_id, x.missed
      from public.missed_lineup_weeks(p_league) x
     where x.missed >= 2 and public.removes_inactive_teams(p_league) and not public.team_is_removed(x.member_id)
       and exists (select 1 from public.roster_gymnasts r where r.league_member_id = x.member_id)
       and not exists (select 1 from public.lineup_selections ls where ls.league_member_id = x.member_id
                        and ls.season_year = public.current_season() and ls.week_number >= public.current_lineup_week())
$function$;

-- The earliest a team with 3 or more missed weeks can be removed: a day after the latest lock, so there's time to excuse a week,
-- and 6 days after its warning went up.
create function public.removal_due_at(p_member bigint) returns timestamptz
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select greatest(public.lineup_lock_at(public.current_season(), public.current_lineup_week() - 1) + interval '24 hours',
                    coalesce((select warned_at from public.team_warnings where league_member_id = p_member), now()) + interval '6 days')
$function$;

-- Runs hourly: notes new warnings, forgets ones that no longer apply, and removes teams whose time is up.
create function public.process_inactive_teams() returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l record; m record; n int := 0;
    v_next int := public.current_lineup_week();
begin
    if v_next < 3 or v_next > 21 then
        return 0;
    end if;
    for l in select id from public.leagues order by id loop
        begin
            perform 1 from public.leagues where id = l.id for update;
            delete from public.team_warnings w using public.league_members x
             where x.id = w.league_member_id and x.league_id = l.id and w.league_member_id not in (select member_id from public.teams_to_warn(l.id));
            insert into public.team_warnings (league_member_id) select member_id from public.teams_to_warn(l.id) on conflict do nothing;
            for m in select member_id from public.teams_to_warn(l.id) where missed >= 3 and public.removal_due_at(member_id) <= now()
                      order by missed desc, member_id loop
                exit when not public.removes_inactive_teams(l.id);
                if public.remove_inactive_team(m.member_id) then n := n + 1; end if;
            end loop;
        exception when others then
            raise warning 'checking inactive teams failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $function$;

-- What the site shows. Everyone in the league sees which teams were removed. Missed weeks go only to the team itself and the host.
create function public.inactive_teams(p_league bigint)
returns table (member_id bigint, team_name text, missed int, due_at timestamptz, removed_id bigint, removed_at timestamptz, gymnasts int, still_free int)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    with me as (select public.is_commissioner(p_league) as host),
    gone as (
        select t.league_member_id, coalesce(m.team_name, t.team_name), null::int, null::timestamptz, t.id, t.removed_at, cardinality(t.gymnast_ids),
               (select count(*)::int from unnest(t.gymnast_ids) g
                 where exists (select 1 from public.gymnasts x where x.id = g and x.active)
                   and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g))
          from public.removed_teams t left join public.league_members m on m.id = t.league_member_id
         where t.league_id = p_league and t.restored_at is null
    ),
    late as (
        select m.id, m.team_name, x.missed, case when x.missed >= 3 then public.removal_due_at(m.id) end, null::bigint, null::timestamptz, null::int, null::int
          from public.teams_to_warn(p_league) x join public.league_members m on m.id = x.member_id
         where (select host from me) or m.user_id = auth.uid()
    )
    select * from (select * from gone union all select * from late) a
     where (select host from me) or exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid())
$function$;

-- Brings a team back with every gymnast nobody else has picked up. Gymnasts on another team stay there.
create function public.restore_removed_team(p_removed bigint) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    t public.removed_teams;
    v_size int; v_have int; v_back int := 0; g bigint;
begin
    select * into t from public.removed_teams where id = p_removed;
    if t.id is null or not public.is_commissioner(t.league_id) then
        raise exception 'Only the league host can bring a team back' using errcode = '42501';
    end if;
    select roster_size into v_size from public.leagues where id = t.league_id for update;
    select * into t from public.removed_teams where id = p_removed for update;
    if t.restored_at is not null then
        raise exception 'That team is already back' using errcode = 'check_violation';
    end if;
    update public.removed_teams set restored_at = now(), restored_by = auth.uid() where id = p_removed;
    -- If the player left the league, this only lets them join again.
    if t.league_member_id is null then
        return jsonb_build_object('back', 0, 'total', cardinality(t.gymnast_ids), 'left', true);
    end if;
    select count(*) into v_have from public.roster_gymnasts where league_member_id = t.league_member_id;
    perform public.begin_roster_tx(t.league_id, 'commissioner', 'Brought the team back');
    foreach g in array t.gymnast_ids loop
        exit when v_have + v_back >= v_size;
        if exists (select 1 from public.gymnasts where id = g and active)
           and not exists (select 1 from public.roster_gymnasts where league_id = t.league_id and gymnast_id = g) then
            insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (t.league_id, t.league_member_id, g);
            v_back := v_back + 1;
        end if;
    end loop;
    perform public.end_roster_tx();
    return jsonb_build_object('back', v_back, 'total', cardinality(t.gymnast_ids), 'left', false);
end $function$;

create function public.set_remove_inactive(p_league bigint, p_on boolean) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can change league settings' using errcode = '42501';
    end if;
    update public.leagues set remove_inactive = coalesce(p_on, remove_inactive), settings_updated_at = now() where id = p_league;
end $function$;

-- A removed team can't pick up gymnasts, and its player can't get around that by leaving and joining again.
create function public.guard_removed_team() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    if tg_table_name = 'league_members' then
        if exists (select 1 from public.removed_teams where league_id = new.league_id and user_id = new.user_id and restored_at is null) then
            raise exception 'Your team was removed from this league. Ask your league host to bring it back.' using errcode = 'check_violation';
        end if;
    elsif public.team_is_removed(new.league_member_id) then
        raise exception 'This team was removed. The league host has to bring it back first.' using errcode = 'check_violation';
    end if;
    return new;
end $function$;
create trigger ab_removed_team before insert on public.league_members for each row execute function public.guard_removed_team();
create trigger ab_removed_team before insert on public.roster_gymnasts for each row execute function public.guard_removed_team();
create trigger ab_removed_team before insert on public.waiver_claims for each row execute function public.guard_removed_team();
create trigger ab_removed_team before insert on public.trade_requests for each row execute function public.guard_removed_team();

-- Removed teams don't take a turn in the waiver order. Otherwise the same as before.
create or replace function public.waiver_base_order(p_league bigint) returns bigint[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select coalesce(array_agg(m.id order by coalesce(t.total, 0) asc,
                                          coalesce(m.draft_position, 100000) desc, m.id desc), '{}')
      from public.league_members m
      left join (select league_member_id, sum(total) as total from public.team_week_scores
                  where league_id = p_league and season_year = public.current_season()
                  group by league_member_id) t on t.league_member_id = m.id
     where m.league_id = p_league and m.is_playing and not public.team_is_removed(m.id)
$function$;

-- The daily league copies include removals.
create or replace function league_backups.tables() returns table (n int, t text, owned_by text)
language sql immutable set search_path to 'pg_catalog' as $function$
    values (1, 'leagues', 'id = $1'),
           (2, 'league_members', 'league_id = $1'),
           (3, 'roster_gymnasts', 'league_id = $1'),
           (4, 'draft_list_entries', 'league_member_id in (select id from public.league_members where league_id = $1)'),
           (5, 'lineup_selections', 'league_id = $1'),
           (6, 'league_scoring_periods', 'league_id = $1'),
           (7, 'waiver_runs', 'league_id = $1'),
           (8, 'waiver_claims', 'league_id = $1'),
           (9, 'league_transactions', 'league_id = $1'),
           (10, 'league_transaction_items', 'transaction_id in (select id from public.league_transactions where league_id = $1)'),
           (11, 'trade_requests', 'league_id = $1'),
           (12, 'live_drafts', 'league_id = $1'),
           (13, 'live_draft_seats', 'league_member_id in (select id from public.league_members where league_id = $1)'),
           (14, 'live_draft_picks', 'league_id = $1'),
           (15, 'league_discord', 'league_id = $1'),
           (16, 'removed_teams', 'league_id = $1'),
           (17, 'team_warnings', 'league_member_id in (select id from public.league_members where league_id = $1)')
$function$;

-- Restoring a copy skips removals of players who are gone, like every other table with a team in it.
do $do$
declare v text := pg_get_functiondef('league_backups.restore(bigint, timestamptz)'::regprocedure);
begin
    if position('''trade_requests'', ''live_draft_seats''' in v) = 0 then
        raise exception 'league_backups.restore has changed. Check it, then update this file.';
    end if;
    execute replace(v, '''trade_requests'', ''live_draft_seats''', '''trade_requests'', ''removed_teams'', ''team_warnings'', ''live_draft_seats''');
end $do$;

-- League History records when a host turns this on or off.
do $do$
declare v text := pg_get_functiondef('public.log_league_rules()'::regprocedure);
begin
    if position('''other_trade_rules'', ''autodraft_start_at''' in v) = 0 then
        raise exception 'log_league_rules has changed. Check it, then update this file.';
    end if;
    execute replace(v, '''other_trade_rules'', ''autodraft_start_at''', '''other_trade_rules'', ''remove_inactive'', ''autodraft_start_at''');
end $do$;

revoke all on function public.team_is_removed(bigint), public.missed_lineup_weeks(bigint), public.removes_inactive_teams(bigint),
    public.remove_inactive_team(bigint), public.process_inactive_teams(), public.inactive_teams(bigint),
    public.teams_to_warn(bigint), public.removal_due_at(bigint),
    public.restore_removed_team(bigint), public.set_remove_inactive(bigint, boolean), public.guard_removed_team(), public.stamp_inactive_rule() from public, anon, authenticated;
grant execute on function public.inactive_teams(bigint), public.restore_removed_team(bigint), public.set_remove_inactive(bigint, boolean) to authenticated;
commit;
