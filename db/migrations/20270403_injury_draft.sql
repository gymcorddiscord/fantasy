-- Preseason injury draft (v0.3.281): after a league has drafted and before Week 1 locks, the league host can let teams
-- replace injured gymnasts from the draft pool. It runs once, like the waiver wire.
--   * The host picks which gymnasts can be dropped, and when it runs: from Dec 15 until an hour before Week 1 locks.
--   * Each team gets one trade per round for gymnasts on that list. Nobody has to trade, and the site never picks for anyone.
--   * While it's open, nobody can add or drop gymnasts any other way, the league host included.
--   * Someone who's swapped out can't come back to the same team that season. Only the league host can undo that, with a roster move.
--   * Trade lists are waiver_claims with an injury_draft_id. Only their owner can read them, as before.
--   * injury_draft() is all the site reads. The tables themselves are closed.
--   * It's for the 2028 season on. To start sooner: update public.injury_draft_settings set first_season = 2027;
-- Run it before the site, and 20270403_injury_draft_schedule.sql after it. Undo: 20270403_injury_draft_UNDO.sql
begin;
set local lock_timeout = '3s'; -- gives up instead of making both sites wait. It can be run again.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;

create table public.injury_draft_settings (
    id           int primary key default 1 check (id = 1),
    first_season int not null default 2028
);
insert into public.injury_draft_settings default values;

create table public.injury_drafts (
    id          bigint generated always as identity primary key,
    league_id   bigint not null references public.leagues (id) on delete cascade,
    season_year int not null,
    status      text not null default 'open' check (status in ('open', 'done', 'cancelled')),
    run_at      timestamptz not null,
    team_ids    bigint[] not null,            -- who goes first in round 1. Every other round is the other way round.
    note        text,                         -- why the site called it off, if it did
    created_at  timestamptz not null default now(),
    finished_at timestamptz
);
-- One per league and season, not counting ones that were called off.
create unique index injury_drafts_one on public.injury_drafts (league_id, season_year) where status <> 'cancelled';
create index injury_drafts_due on public.injury_drafts (run_at) where status = 'open';

create table public.injury_draft_gymnasts (
    injury_draft_id  bigint not null references public.injury_drafts (id) on delete cascade,
    league_id        bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    gymnast_id       bigint not null references public.gymnasts (id) on delete cascade,
    on_list          boolean not null,        -- can be dropped
    marked           boolean not null,        -- the site had her as injured. When this isn't on_list, the host decided.
    swapped_at       timestamptz,
    primary key (injury_draft_id, gymnast_id)
);
create index injury_draft_gymnasts_team on public.injury_draft_gymnasts (league_member_id, gymnast_id);
create index injury_draft_gymnasts_league on public.injury_draft_gymnasts (league_id);

-- No foreign key: a copy of a league is put back with its claims first. Both go when their league goes.
alter table public.waiver_claims add column injury_draft_id bigint;
create index waiver_claims_injury_draft on public.waiver_claims (injury_draft_id) where injury_draft_id is not null;

alter table public.injury_draft_settings enable row level security;
alter table public.injury_drafts enable row level security;
alter table public.injury_draft_gymnasts enable row level security;
revoke all on public.injury_draft_settings, public.injury_drafts, public.injury_draft_gymnasts from public, anon, authenticated;
revoke all on sequence public.injury_drafts_id_seq from public, anon, authenticated;
grant all on public.injury_draft_settings, public.injury_drafts, public.injury_draft_gymnasts to service_role;
do $$ declare t text; begin
    foreach t in array array['injury_drafts', 'injury_draft_gymnasts'] loop
        execute format('create trigger site_closed_guard before insert or update or delete on public.%I for each statement execute function public.site_closed_guard()', t);
        execute format('create trigger members_only_guard before insert or update or delete on public.%I for each statement execute function public.members_only_guard()', t);
        execute format('create trigger test_date_write_guard before insert or update or delete on public.%I for each row execute function public.test_date_write_guard()', t);
    end loop;
end $$;

create function public.injury_draft_opens(p_season int) returns timestamptz
language sql stable set search_path to 'public', 'pg_temp' as $function$
    select make_date(p_season - 1, 12, 15)::timestamp at time zone 'America/New_York'
$function$;

-- The last time it can run: everyone still gets an hour to put their new gymnasts in a lineup.
create function public.injury_draft_latest(p_season int) returns timestamptz
language sql stable set search_path to 'public', 'pg_temp' as $function$
    select public.lineup_lock_at(p_season, 1) - interval '1 hour'
$function$;

create function public.open_injury_draft(p_league bigint) returns bigint
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    -- Not after Week 1 locks, so a league is never stuck if the timed job didn't run.
    select id from public.injury_drafts where league_id = p_league and status = 'open' and now() < public.lineup_lock_at(season_year, 1)
$function$;

-- This team replaced her in this season's injury draft.
create function public.swapped_out(p_member bigint, p_gymnast bigint) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select exists (select 1 from public.injury_draft_gymnasts x join public.injury_drafts d on d.id = x.injury_draft_id
                    where x.league_member_id = p_member and x.gymnast_id = p_gymnast and x.swapped_at is not null and d.season_year = public.current_season())
$function$;

-- Everything the site shows about it. Null for anyone who isn't in the league.
create function public.injury_draft(p_league bigint) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_season int := public.current_season();
    d public.injury_drafts;
begin
    if not public.may_read_leagues() or not (public.is_commissioner(p_league)
        or exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid())) then
        return null;
    end if;
    select * into d from public.injury_drafts where league_id = p_league and season_year = v_season order by (status = 'cancelled'), id desc limit 1;
    return jsonb_build_object(
        'on', v_season >= (select first_season from public.injury_draft_settings) or public.is_qa_league(p_league),
        'opens', public.injury_draft_opens(v_season),
        'latest', public.injury_draft_latest(v_season),
        -- The host's note on Lineups only shows when there is someone worth replacing.
        'long_term', exists (select 1 from public.roster_gymnasts r join public.gymnasts g on g.id = r.gymnast_id where r.league_id = p_league and g.injury_status = 'long_term'),
        'draft', case when d.id is not null then jsonb_build_object(
            'id', d.id, 'status', d.status, 'run_at', d.run_at, 'note', d.note,
            'order', (select coalesce(jsonb_agg(t order by i), '[]') from unnest(d.team_ids) with ordinality u (t, i)
                       where exists (select 1 from public.league_members where id = t)),
            'gymnasts', (select coalesce(jsonb_agg(jsonb_build_object('id', gymnast_id, 'team', league_member_id, 'on_list', on_list, 'marked', marked, 'swapped', swapped_at is not null)
                                                   order by league_member_id, gymnast_id), '[]')
                           from public.injury_draft_gymnasts where injury_draft_id = d.id)) end);
end $function$;

-- Opens it, or changes the one that's open. p_order is only for a host who wants a different order: every team once, first one first.
create function public.save_injury_draft(p_league bigint, p_run_at timestamptz, p_gymnasts bigint[], p_order bigint[] default null) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    l public.leagues := public.league_for_host(p_league, 'set up an injury draft');
    d public.injury_drafts;
    v_season int := public.current_season();
    v_now timestamptz := public.app_now();
    v_teams bigint[];
    v_name text;
    v_added jsonb;
    v_taken_off jsonb;
    v_new boolean;
begin
    if v_season < (select first_season from public.injury_draft_settings) and not public.is_qa_league(p_league) then
        raise exception 'Injury drafts aren''t open yet' using errcode = 'check_violation';
    elsif v_now < public.injury_draft_opens(v_season) then
        raise exception 'You can set this up from December 15' using errcode = 'check_violation';
    elsif public.rosters_locked() then
        raise exception 'Week 1 has locked, so it''s too late for an injury draft' using errcode = 'check_violation';
    elsif l.draft_style <> 'previously_drafted' and l.autodraft_completed_at is null then
        raise exception 'Your league has to draft first' using errcode = 'check_violation';
    end if;
    select * into d from public.injury_drafts where league_id = p_league and season_year = v_season and status <> 'cancelled' for update;
    v_new := d.id is null;
    if d.status = 'done' then
        raise exception 'Your league already had its injury draft this season' using errcode = 'check_violation';
    elsif not v_new and d.run_at <= v_now then
        raise exception 'The injury draft is running now' using errcode = 'check_violation';
    end if;
    -- Any change, also to the list or the order, leaves teams an hour to answer it.
    if p_run_at is null or p_run_at < v_now + interval '1 hour' then
        raise exception 'Pick a time at least an hour from now, so everyone can make their trade list' using errcode = 'check_violation';
    elsif p_run_at > public.injury_draft_latest(v_season) then
        raise exception 'It has to run at least an hour before Week 1 locks' using errcode = 'check_violation';
    end if;

    p_gymnasts := coalesce((select array_agg(distinct g) from unnest(p_gymnasts) g where g is not null), '{}');
    if cardinality(p_gymnasts) = 0 then
        raise exception 'Pick at least one gymnast who can be dropped' using errcode = 'check_violation';
    end if;
    select g.first_name || ' ' || g.last_name into v_name from unnest(p_gymnasts) p left join public.gymnasts g on g.id = p
     where not exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p) limit 1;
    if found then
        raise exception '% isn''t on a team in this league', coalesce(v_name, 'That gymnast') using errcode = 'check_violation';
    end if;

    select coalesce(array_agg(id), '{}') into v_teams from public.league_members m where league_id = p_league and is_playing and not public.team_is_removed(id);
    if p_order is not null then
        if array_ndims(p_order) <> 1 or cardinality(p_order) <> cardinality(v_teams) or not (p_order @> v_teams and p_order <@ v_teams) then
            raise exception 'The teams have changed. Refresh and check the order.' using errcode = 'check_violation';
        end if;
        v_teams := p_order;
    elsif not v_new then
        v_teams := d.team_ids;
    elsif exists (select 1 from public.league_members where id = any (v_teams) and draft_position is not null) then
        -- Last in the first round goes first.
        select array_agg(id order by coalesce(draft_position, 100000) desc, id desc) into v_teams from public.league_members where id = any (v_teams);
    else
        select array_agg(id order by random()) into v_teams from public.league_members where id = any (v_teams);
    end if;

    if v_new then
        insert into public.injury_drafts (league_id, season_year, run_at, team_ids) values (p_league, v_season, p_run_at, v_teams) returning * into d;
    end if;
    select coalesce(jsonb_agg(g.first_name || ' ' || g.last_name order by g.last_name, g.id), '[]') into v_added from public.gymnasts g
     where g.id = any (p_gymnasts) and not exists (select 1 from public.injury_draft_gymnasts x where x.injury_draft_id = d.id and x.gymnast_id = g.id and x.on_list);
    select coalesce(jsonb_agg(g.first_name || ' ' || g.last_name order by g.last_name, g.id), '[]') into v_taken_off from public.gymnasts g
      join public.injury_draft_gymnasts x on x.injury_draft_id = d.id and x.gymnast_id = g.id where x.on_list and g.id <> all (p_gymnasts);
    if not v_new and v_added = '[]' and v_taken_off = '[]' and p_run_at = d.run_at and v_teams = d.team_ids then
        return d.id;
    end if;

    -- Everyone who can be dropped, and everyone marked injured whom the host left out, so the league sees both.
    insert into public.injury_draft_gymnasts (injury_draft_id, league_id, league_member_id, gymnast_id, on_list, marked)
    select d.id, p_league, r.league_member_id, g.id, g.id = any (p_gymnasts), g.injury_status <> 'healthy'
      from public.roster_gymnasts r join public.gymnasts g on g.id = r.gymnast_id
     where r.league_id = p_league and (g.id = any (p_gymnasts) or g.injury_status <> 'healthy')
    on conflict (injury_draft_id, gymnast_id) do update set on_list = excluded.on_list, marked = injury_draft_gymnasts.marked or excluded.marked;
    update public.injury_draft_gymnasts set on_list = false where injury_draft_id = d.id and on_list and gymnast_id <> all (p_gymnasts);
    if not v_new then
        update public.injury_drafts set run_at = p_run_at, team_ids = v_teams where id = d.id;
        perform set_config('gymcord.privileged', 'on', true);
        update public.waiver_claims set status = 'invalid', result_note = 'Your league host took her off the injury list'
         where injury_draft_id = d.id and status = 'pending' and drop_gymnast_id <> all (p_gymnasts);
        perform set_config('gymcord.privileged', '', true);
    end if;
    insert into public.league_transactions (league_id, kind, actor_id, changes) values (p_league, 'rules', auth.uid(), jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'what', case when v_new then 'injury_draft' else 'injury_draft_changed' end,
        'to', case when v_new or p_run_at <> d.run_at then p_run_at end,
        'count', case when v_new then cardinality(p_gymnasts) end,
        'added', case when not v_new and v_added <> '[]' then v_added end,
        'removed', case when v_taken_off <> '[]' then v_taken_off end,
        'order', case when not v_new and v_teams <> d.team_ids then true end))));
    return d.id;
end $function$;

create function public.cancel_injury_draft(p_league bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_id bigint;
begin
    perform public.league_for_host(p_league, 'cancel the injury draft');
    update public.injury_drafts set status = 'cancelled', finished_at = now() where league_id = p_league and status = 'open' returning id into v_id;
    if v_id is null then return; end if;
    perform set_config('gymcord.privileged', 'on', true);
    update public.waiver_claims set status = 'cancelled', result_note = 'The league host canceled the injury draft' where injury_draft_id = v_id and status = 'pending';
    perform set_config('gymcord.privileged', '', true);
    insert into public.league_transactions (league_id, kind, actor_id, changes) values (p_league, 'rules', auth.uid(), '[{"what": "injury_draft_canceled"}]');
end $function$;

-- One trade per team per round, from the top of each team's list, until nobody has a trade left that works.
create function public.run_injury_draft(p_id bigint) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    d public.injury_drafts;
    v_run bigint;
    v_tx bigint;
    v_round int := 0;
    v_in_round int;
    v_awarded int := 0;
    v_member bigint;
    v_note text;
    v_status text;
    c record;
begin
    select league_id into d.league_id from public.injury_drafts where id = p_id;
    perform pg_advisory_xact_lock(hashtext('waivers'), d.league_id::int);
    -- Trade lists being saved finish first, and later ones find it closed.
    perform 1 from public.leagues where id = d.league_id for update;
    select * into d from public.injury_drafts where id = p_id for update;
    if d.id is null or d.status <> 'open' or d.run_at > now() then return; end if;
    perform set_config('gymcord.privileged', 'on', true);
    if now() >= public.lineup_lock_at(d.season_year, 1) then
        v_note := 'The site couldn''t run it before Week 1 locked, so no team changed';
        update public.waiver_claims set status = 'cancelled', result_note = v_note where injury_draft_id = d.id and status = 'pending';
        update public.injury_drafts set status = 'cancelled', note = v_note, finished_at = now() where id = d.id;
        insert into public.league_transactions (league_id, kind, changes) values (d.league_id, 'rules', '[{"what": "injury_draft_missed"}]');
        perform set_config('gymcord.privileged', '', true);
        return;
    end if;
    insert into public.waiver_runs (league_id, scheduled_for) values (d.league_id, d.run_at) returning id into v_run;
    -- Anyone who joined after it was set up goes last.
    select d.team_ids || coalesce(array_agg(id order by id), '{}') into d.team_ids from public.league_members where league_id = d.league_id and is_playing and id <> all (d.team_ids);
    loop
        v_round := v_round + 1;
        v_in_round := 0;
        foreach v_member in array public.waiver_round_order(d.team_ids, 'reverse_snake', v_round) loop
            for c in select * from public.waiver_claims where league_member_id = v_member and injury_draft_id = d.id and status = 'pending' order by rank, id loop
                v_status := 'invalid';
                v_note := null;
                select 'Claimed by ' || m.team_name into v_note from public.roster_gymnasts r join public.league_members m on m.id = r.league_member_id
                 where r.league_id = d.league_id and r.gymnast_id = c.add_gymnast_id;
                if v_note is not null then
                    v_status := 'lost';
                elsif not exists (select 1 from public.gymnasts where id = c.add_gymnast_id and active) then
                    v_note := 'That gymnast is no longer in the draft pool';
                elsif not exists (select 1 from public.injury_draft_gymnasts where injury_draft_id = d.id and league_member_id = v_member and gymnast_id = c.drop_gymnast_id and on_list and swapped_at is null)
                   or not exists (select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id) then
                    v_note := 'The gymnast you meant to drop already left your roster';
                else
                    begin
                        insert into public.league_transactions (league_id, kind, note, waiver_run_id) values (d.league_id, 'waiver', 'Injury draft', v_run) returning id into v_tx;
                        perform set_config('gymcord.tx_id', v_tx::text, true);
                        delete from public.roster_gymnasts where league_member_id = v_member and gymnast_id = c.drop_gymnast_id;
                        insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id) values (d.league_id, v_member, c.add_gymnast_id);
                        v_status := 'won';
                        v_note := 'Round ' || v_round;
                    exception when check_violation then
                        v_note := sqlerrm;   -- One per school, nobody from your other teams, and so on.
                    end;
                    perform set_config('gymcord.tx_id', '', true);
                end if;
                update public.waiver_claims set status = v_status, result_note = v_note, run_id = v_run where id = c.id;
                continue when v_status <> 'won';
                update public.injury_draft_gymnasts set swapped_at = now() where injury_draft_id = d.id and gymnast_id = c.drop_gymnast_id;
                update public.waiver_claims set status = 'invalid', result_note = 'That drop was used by a claim that won', run_id = v_run
                 where injury_draft_id = d.id and league_member_id = v_member and status = 'pending' and drop_gymnast_id = c.drop_gymnast_id;
                v_in_round := v_in_round + 1;
                exit;
            end loop;
        end loop;
        v_awarded := v_awarded + v_in_round;
        exit when v_in_round = 0 or v_round > 200;
    end loop;
    update public.waiver_claims set status = 'invalid', result_note = 'The injury draft is over', run_id = v_run where injury_draft_id = d.id and status = 'pending';
    perform set_config('gymcord.privileged', '', true);
    update public.injury_drafts set status = 'done', finished_at = now() where id = d.id;
    update public.waiver_runs set finished_at = now(), awarded = v_awarded,
           failed = (select count(*) from public.waiver_claims where run_id = v_run and status <> 'won') where id = v_run;
end $function$;

create function public.process_injury_drafts() returns int
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_id bigint; n int := 0; v_from timestamptz := clock_timestamp();
begin
    for v_id in select id from public.injury_drafts where status = 'open' and run_at <= now() order by run_at loop
        begin
            perform public.run_injury_draft(v_id);
            n := n + 1;
        exception when others then
            raise warning 'injury draft % failed: %', v_id, sqlerrm;
        end;
        exit when clock_timestamp() > v_from + interval '10 seconds';   -- The next run, 5 minutes later, takes the rest.
    end loop;
    return n;
end $function$;

-- Rosters stay put while an injury draft is open, and nobody who was swapped out goes back to the same team.
create function public.guard_injury_draft() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
    v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
    v_league bigint := (v_row ->> 'league_id')::bigint;
    v_member bigint := (v_row ->> 'league_member_id')::bigint;
    v_gymnast bigint := coalesce(v_row ->> 'gymnast_id', v_row ->> 'add_gymnast_id')::bigint;
begin
    -- Saving a new roster order also comes through here as an insert.
    if tg_op = 'INSERT' and exists (select 1 from public.roster_gymnasts where league_member_id = v_member and gymnast_id = v_gymnast) then
        return new;
    end if;
    if tg_table_name = 'roster_gymnasts' and auth.uid() is not null and coalesce(current_setting('gymcord.privileged', true), '') <> 'on'
       and public.open_injury_draft(v_league) is not null and exists (select 1 from public.league_members where id = v_member) then
        raise exception 'Your league''s injury draft is open, so nobody can add or drop gymnasts until it''s done' using errcode = 'check_violation';
    end if;
    if tg_op <> 'DELETE' and coalesce(current_setting('gymcord.team_back', true), '') <> 'on'
       and public.swapped_out(v_member, v_gymnast)
       and not exists (select 1 from public.league_transactions where id = nullif(current_setting('gymcord.tx_id', true), '')::bigint and kind = 'commissioner') then
        raise exception '% was swapped out in the injury draft, so she can''t come back to the same team this season',
            (select first_name || ' ' || last_name from public.gymnasts where id = v_gymnast) using errcode = 'check_violation';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $function$;
create trigger ad_injury_draft before insert or delete on public.roster_gymnasts for each row execute function public.guard_injury_draft();
create trigger ad_injury_draft before insert or update of add_gymnast_id on public.waiver_claims for each row execute function public.guard_injury_draft();

-- Trades for the injury draft go on the same list as waiver trades, in any league that has one open.
select pg_temp.edit('public.validate_waiver_claim()', $a$    if v_league.trade_mode <> 'waiver' then$a$, $b$    if tg_op = 'UPDATE' then
        new.injury_draft_id := old.injury_draft_id;
    else
        new.injury_draft_id := null;
        if public.open_injury_draft(new.league_id) is not null then
            perform 1 from public.leagues where id = new.league_id for key share;   -- Waits for a run that's going on, which closes it.
            new.injury_draft_id := public.open_injury_draft(new.league_id);
        end if;
    end if;
    if new.injury_draft_id is not null and new.status = 'pending' then
        if public.app_now() >= (select run_at from public.injury_drafts where id = new.injury_draft_id) then
            raise exception 'The injury draft is running now, so trade lists are closed' using errcode = 'check_violation';
        elsif not exists (select 1 from public.injury_draft_gymnasts where injury_draft_id = new.injury_draft_id and league_member_id = new.league_member_id
                             and gymnast_id = new.drop_gymnast_id and on_list) then
            raise exception 'You can only drop gymnasts on your league host''s injury list' using errcode = 'check_violation';
        end if;
    end if;
    if v_league.trade_mode <> 'waiver' and new.injury_draft_id is null then$b$);
select pg_temp.edit('public.validate_waiver_claim()', $a$if tg_op = 'INSERT' and not public.rosters_locked() then$a$, $b$if tg_op = 'INSERT' and new.injury_draft_id is null and not public.rosters_locked() then$b$);
select pg_temp.edit('public.validate_waiver_claim()', $a$if tg_op = 'INSERT' and public.app_now() < public.waivers_open_at(new.league_id) then$a$,
    $b$if tg_op = 'INSERT' and new.injury_draft_id is null and public.app_now() < public.waivers_open_at(new.league_id) then$b$);
-- Saving other settings in a league without waivers leaves the injury draft's trade lists alone.
select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending';$a$, $b$result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending' and injury_draft_id is null;$b$);
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', $a$    select * into v_league from public.leagues where id = p_league for update;
$a$, $b$    select * into v_league from public.leagues where id = p_league for update;
    if public.open_injury_draft(p_league) is not null then
        raise exception 'The injury draft is open, so rosters can''t change until it''s done. Cancel it first if something needs fixing.' using errcode = 'check_violation';
    end if;
$b$);
-- A trade for someone who can't come back is turned down, instead of stopping everyone's waivers. The injury draft's own trades wait for it.
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                      where league_member_id = v_member and status = 'pending' and league_id = p_league
$a$, $b$                      where league_member_id = v_member and status = 'pending' and league_id = p_league and injury_draft_id is null
$b$);
select pg_temp.edit('public.run_waivers_internal(bigint, timestamptz, uuid, uuid)', $a$                select count(*) into v_size from public.roster_gymnasts where league_member_id = v_member;
$a$, $b$                if public.swapped_out(v_member, c.add_gymnast_id) then
                    update public.waiver_claims set status = 'invalid', result_note = 'You swapped her out in the injury draft', run_id = v_run where id = c.id;
                    v_failed := v_failed + 1;
                    continue;
                end if;
                select count(*) into v_size from public.roster_gymnasts where league_member_id = v_member;
$b$);
-- Checked with the league locked, so one can't open in the same moment.
select pg_temp.edit('public.review_trade_request(bigint, boolean, text)', $a$    perform 1 from public.leagues where id = r.league_id for update;$a$, $b$    perform 1 from public.leagues where id = r.league_id for update;
    if public.open_injury_draft(r.league_id) is not null then
        raise exception 'The injury draft is open, so rosters can''t change until it''s done' using errcode = 'check_violation';
    end if;$b$);
select pg_temp.edit('public.trade_request_problem(bigint, bigint, bigint[], bigint[])', $a$        if g in (select o.id from public.leftover_taken(p_member) o) then$a$,
$b$        if public.swapped_out(p_member, g) then
            select first_name || ' ' || last_name into v_name from public.gymnasts where id = g;
            return coalesce(v_name, 'A gymnast') || ' was swapped out in the injury draft, so she can''t come back to the same team this season';
        end if;
        if g in (select o.id from public.leftover_taken(p_member) o) then$b$);

select pg_temp.edit('league_backups.tables()', '(19, ''partner_swaps'', ''league_id = $1'')',
    '(19, ''partner_swaps'', ''league_id = $1''),
           (20, ''injury_drafts'', ''league_id = $1''),
           (21, ''injury_draft_gymnasts'', ''league_id = $1'')');
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', '''partner_links'')', '''partner_links'', ''injury_draft_gymnasts'')');

revoke all on function public.injury_draft_opens(int), public.injury_draft_latest(int), public.open_injury_draft(bigint), public.swapped_out(bigint, bigint), public.run_injury_draft(bigint),
    public.process_injury_drafts(), public.guard_injury_draft() from public, anon, authenticated;
revoke all on function public.injury_draft(bigint), public.save_injury_draft(bigint, timestamptz, bigint[], bigint[]), public.cancel_injury_draft(bigint) from public, anon;
grant execute on function public.injury_draft(bigint), public.save_injury_draft(bigint, timestamptz, bigint[], bigint[]), public.cancel_injury_draft(bigint) to authenticated;
notify pgrst, 'reload schema';
commit;
