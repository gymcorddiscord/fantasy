-- Wheelie leagues: a live or slow draft where a wheel decides. leagues.draft_wheel is
--   'school'   you spin a school, then draft anyone who's left there
--   'gymnast'  you spin a gymnast, and that's your pick
-- and null is an ordinary draft. The pool is leagues.pool_limit, as in every other draft.
--
--   * The database draws, before any wheel turns. Every school (or gymnast) on the wheel has the same chance.
--   * A spin is saved for its turn. Refreshing, a second tap or the host undoing a pick can't get another one.
--   * Off the wheel: schools with nobody left for this team, and anyone out for the season while there's someone else.
--   * Out of time, or on autopick, the site spins and then picks from the draft list at that school.
--
-- Nothing changes for leagues without a wheel. Run it while no live draft is running. Undo: 20270405_wheel_drafts_UNDO.sql.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null and slow is not true) then
        raise exception 'A live draft is running. Nothing was changed.';
    end if;
end $$;

create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.leagues
    add column if not exists draft_wheel text,
    add constraint leagues_draft_wheel_check check (draft_wheel is null or (draft_wheel in ('school', 'gymnast') and draft_style = 'live'));
grant select (draft_wheel) on public.leagues to anon, authenticated;
grant insert (draft_wheel) on public.leagues to authenticated;   -- changing it goes through wheel_settings()

-- The wheel this draft started with.
alter table public.live_drafts add column if not exists wheel text;

create table public.live_draft_spins (
    league_id bigint not null references public.leagues (id) on delete cascade,
    n int not null,                                                        -- the pick it's for, counting from 0
    league_member_id bigint references public.league_members (id) on delete set null,
    ncaa_team_id bigint references public.ncaa_teams (id),
    gymnast_id bigint references public.gymnasts (id),                     -- only on a gymnast wheel
    options bigint[] not null default '{}',                                -- the schools on the wheel, in the order they're drawn
    choices int not null,                                                  -- how many schools or gymnasts were on it
    by_site boolean not null default false,
    spun_at timestamptz not null default clock_timestamp(),
    primary key (league_id, n)
);
-- Only the functions below read and write it.
alter table public.live_draft_spins enable row level security;
revoke all on public.live_draft_spins from public, anon, authenticated;
create index live_draft_spins_member on public.live_draft_spins (league_member_id);

-- Settled once the draft starts, like the draft pool.
create or replace function public.guard_draft_wheel()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if new.draft_wheel is distinct from old.draft_wheel
       and (old.autodraft_completed_at is not null or exists (select 1 from public.live_drafts where league_id = new.id and phase <> 'lobby')) then
        raise exception 'The draft has already started, so the wheel can''t change' using errcode = 'check_violation';
    end if;
    return new;
end $$;
revoke all on function public.guard_draft_wheel() from public, anon, authenticated;
create trigger leagues_guard_draft_wheel before update of draft_wheel on public.leagues for each row execute function public.guard_draft_wheel();

-- Everyone this team could draft right now, by the league's own rules.
create or replace function public.wheel_gymnasts(p_league bigint, p_team bigint)
returns table (id bigint, school bigint, out_long boolean) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    with l as materialized (select pool_limit from public.leagues where leagues.id = p_league),
         mine as materialized (select x.ncaa_team_id from public.roster_gymnasts r join public.gymnasts x on x.id = r.gymnast_id
                                where r.league_member_id = p_team and x.ncaa_team_id is not null)
    select g.id, g.ncaa_team_id, g.injury_status = 'long_term'
      from public.gymnasts g, l
     where g.active
       and not exists (select 1 from public.roster_gymnasts r where r.league_id = p_league and r.gymnast_id = g.id)
       and (l.pool_limit is null or g.id in (select p.id from public.pool_gymnasts((select l2.pool_limit from l l2)) p))
       and (not public.pool_has(l.pool_limit, 'one_per_school') or g.ncaa_team_id not in (select m.ncaa_team_id from mine m))
       and g.id not in (select o.id from public.leftover_taken(p_team) o)
$$;

-- The spin for the turn that's on, drawn now if there isn't one yet. Only call it with the league locked.
create or replace function public.live_draft_draw(p_league bigint, p_by_site boolean)
returns public.live_draft_spins language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    s public.live_draft_spins;
    v_team bigint;
begin
    select * into d from public.live_drafts where league_id = p_league;
    v_team := public.live_draft_team(d, d.n);
    if d.wheel is null or d.phase <> 'live' or v_team is null then return null; end if;
    select * into s from public.live_draft_spins where league_id = p_league and n = d.n;
    -- After an undo the spin stays, unless that school has nobody left by now.
    if found and exists (select 1 from public.wheel_gymnasts(p_league, v_team) g
                          where case when s.gymnast_id is null then g.school = s.ncaa_team_id else g.id = s.gymnast_id end) then
        return s;
    end if;
    delete from public.live_draft_spins where league_id = p_league and n = d.n;

    s := null;
    s.league_id := p_league;
    s.n := d.n;
    s.league_member_id := (select id from public.league_members where id = v_team);
    s.by_site := p_by_site;
    s.spun_at := clock_timestamp();
    -- gen_random_uuid() comes from the system's secure random numbers, so nobody can work out the next spin.
    -- Someone out for the season is only on the wheel when nobody else is.
    if d.wheel = 'school' then
        with w as materialized (select * from public.wheel_gymnasts(p_league, v_team)),
             x as (select distinct w.school from w where not w.out_long or not exists (select 1 from w y where not y.out_long))
        select array_agg(x.school order by t.short_name) into s.options from x join public.ncaa_teams t on t.id = x.school;
        s.options := coalesce(s.options, '{}');
        s.choices := cardinality(s.options);
        select o into s.ncaa_team_id from unnest(s.options) o order by gen_random_uuid() limit 1;
    else
        s.options := '{}';
        with w as materialized (select * from public.wheel_gymnasts(p_league, v_team))
        select w.id, w.school, count(*) over () into s.gymnast_id, s.ncaa_team_id, s.choices from w
         where not w.out_long or not exists (select 1 from w y where not y.out_long) order by gen_random_uuid() limit 1;
    end if;
    if s.ncaa_team_id is null then return null; end if;
    insert into public.live_draft_spins select s.*;
    return s;
end $$;

-- The newest spin, for every page to show. Who the site spun for stays out of it: that would say who's on autopick. 'ago' is how long since, so a page that opens later doesn't spin it again.
create or replace function public.live_draft_spin_view(p_league bigint, p_n int)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select jsonb_build_object('n', s.n, 'team', s.league_member_id, 'school', s.ncaa_team_id, 'gymnast', s.gymnast_id, 'options', to_jsonb(s.options),
                              'choices', s.choices, 'ago', greatest(0, floor(extract(epoch from clock_timestamp() - s.spun_at) * 1000)))
      from public.live_draft_spins s where s.league_id = p_league and s.n <= p_n order by s.n desc limit 1
$$;

-- The button. A second tap gets the same spin.
create or replace function public.live_draft_spin(p_league bigint, p_n int, p_have int default null, p_undos int default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    s public.live_draft_spins;
    v_team bigint;
    v_new boolean;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    if d.wheel is null then raise exception 'This draft doesn''t have a wheel' using errcode = 'check_violation'; end if;
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    v_team := public.live_draft_team(d, d.n);
    if not exists (select 1 from public.league_members where id = v_team and user_id = auth.uid()) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null then raise exception 'The draft is paused' using errcode = 'check_violation'; end if;
    v_new := not exists (select 1 from public.live_draft_spins where league_id = p_league and n = d.n);
    s := public.live_draft_draw(p_league, false);
    if s.league_id is null then raise exception 'There''s nobody left on the wheel' using errcode = 'check_violation'; end if;
    if s.gymnast_id is not null then
        perform public.live_draft_apply(p_league, s.gymnast_id, false, false);
        update public.live_draft_seats set missed = 0 where league_member_id = v_team;
    end if;
    -- Watching the wheel doesn't cost anyone time: yours for a school, the next player's for a gymnast.
    if v_new then
        update public.live_drafts set turn_ends_at = turn_ends_at + interval '6 seconds', auto_at = auto_at + interval '6 seconds' where league_id = p_league;
    end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;
revoke all on function public.wheel_gymnasts(bigint, bigint), public.live_draft_draw(bigint, boolean), public.live_draft_spin_view(bigint, int), public.live_draft_spin(bigint, int, int, int)
    from public, anon, authenticated;
grant execute on function public.live_draft_spin(bigint, int, int, int) to authenticated;

-- Host, before the draft starts: school wheel, gymnast wheel or none.
create or replace function public.wheel_settings(p_league bigint, p_wheel text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, true);
    if d.phase <> 'lobby' then raise exception 'The draft has already started' using errcode = 'check_violation'; end if;
    update public.leagues set draft_wheel = p_wheel where id = p_league;
    return public.live_draft_view(p_league, null, null);
end $$;
revoke all on function public.wheel_settings(bigint, text) from public, anon;
grant execute on function public.wheel_settings(bigint, text) to authenticated;

-- ---------- The draft ----------

select pg_temp.edit('public.live_draft_begin(bigint)', 'slow = l.slow_draft,', 'slow = l.slow_draft, wheel = l.draft_wheel,');
-- A canceled draft's spins mustn't come back in the next one.
select pg_temp.edit('public.live_draft_begin(bigint)', '    v_tx := public.begin_roster_tx(', '    delete from public.live_draft_spins where league_id = p_league;
    v_tx := public.begin_roster_tx(');
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', 'slow = false, seconds =', 'slow = false, wheel = null, seconds =');

select pg_temp.edit('public.live_draft_pick(bigint, integer, bigint, integer, integer)', '    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then',
$new$    if d.wheel = 'gymnast' then
        raise exception 'The wheel picks in this draft. Spin it instead.' using errcode = 'check_violation';
    elsif d.wheel = 'school' then
        if not exists (select 1 from public.live_draft_spins where league_id = p_league and n = d.n) then
            raise exception 'Spin the wheel first. If you don''t see it, refresh the page.' using errcode = 'check_violation';
        end if;
        if not exists (select 1 from public.live_draft_spins s join public.gymnasts g on g.ncaa_team_id = s.ncaa_team_id
                        where s.league_id = p_league and s.n = d.n and g.id = p_gymnast) then
            raise exception 'The wheel landed on %. Pick someone from there.', (select t.short_name from public.live_draft_spins s join public.ncaa_teams t on t.id = s.ncaa_team_id
                                                                                 where s.league_id = p_league and s.n = d.n) using errcode = 'check_violation';
        end if;
    end if;
    if exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = p_gymnast) then$new$);

-- Out of time: the site spins, unless you already did, and picks from that school. A gymnast wheel has picked.
select pg_temp.edit('public.live_draft_autopick(bigint)', '    v_on boolean;
begin', '    v_on boolean;
    v_spin public.live_draft_spins;
begin');
select pg_temp.edit('public.live_draft_autopick(bigint)', '    select e.gymnast_id into v_pick', '    if d.wheel is not null and exists (select 1 from public.league_members where id = v_team) then
        v_spin := public.live_draft_draw(p_league, true);
    end if;
    select e.gymnast_id into v_pick');
select pg_temp.edit('public.live_draft_autopick(bigint)', '     where e.league_member_id = v_team
', '     where e.league_member_id = v_team and (v_spin.ncaa_team_id is null or g.ncaa_team_id = v_spin.ncaa_team_id) and (v_spin.gymnast_id is null or g.id = v_spin.gymnast_id)
');
select pg_temp.edit('public.live_draft_autopick(bigint)', '         where g.active and not exists', '         where g.active and (v_spin.ncaa_team_id is null or g.ncaa_team_id = v_spin.ncaa_team_id) and (v_spin.gymnast_id is null or g.id = v_spin.gymnast_id) and not exists');

-- The next player sees the wheel turn before their own clock runs. Someone on autopick doesn't need to.
select pg_temp.edit('public.live_draft_autopick(bigint)', '    perform public.live_draft_apply(p_league, v_pick, true, not v_on);', '    perform public.live_draft_apply(p_league, v_pick, true, not v_on);
    if v_spin.gymnast_id is not null then
        update public.live_drafts set turn_ends_at = turn_ends_at + interval ''6 seconds'', auto_at = auto_at + interval ''6 seconds'' where league_id = p_league and auto_at > turn_ends_at - interval ''1 second'';
    end if;');

-- The same gymnast would come up again.
select pg_temp.edit('public.live_draft_undo(bigint, integer)', '    -- A double tap takes back one pick, not two.', '    if d.wheel = ''gymnast'' then raise exception ''The wheel picked, so there''''s nothing to undo'' using errcode = ''check_violation''; end if;
    -- A double tap takes back one pick, not two.');

select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $a$        'n', coalesce(d.n, 0),$a$, $b$        'wheel', case when coalesce(d.phase, 'lobby') = 'lobby' then l.draft_wheel else d.wheel end,
        'spin', case when d.wheel is not null then public.live_draft_spin_view(l.id, d.n) end,
        'n', coalesce(d.n, 0),$b$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $a$        'n', coalesce(d.n, 0),$a$, $b$        'wheel', case when v_phase = 'lobby' then l.draft_wheel else d.wheel end,
        'spin', case when v_phase <> 'lobby' and d.wheel is not null then public.live_draft_spin_view(l.id, d.n) end,
        'n', coalesce(d.n, 0),$b$);

select pg_temp.edit('public.log_league_rules()', '''slow_draft'', ''pool_limit''', '''slow_draft'', ''draft_wheel'', ''pool_limit''');

-- ---------- The bot ----------

select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$'kind', v_kind, 'n', d.n,$a$, $b$'kind', v_kind, 'wheel', d.wheel, 'n', d.n,$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$'timed_out', p.timed_out, 'auto', p.auto,$a$,
$b$'timed_out', p.timed_out, 'auto', p.auto,
                                                          'spun', (select t.short_name from public.live_draft_spins s join public.ncaa_teams t on t.id = s.ncaa_team_id where s.league_id = p.league_id and s.n = p.n),$b$);

-- On a gymnast wheel nobody needs a draft list, so the reminder doesn't ask for one.
select pg_temp.edit('public.draft_reminders_claim()', $a$'draft_style', v_style,$a$, $b$'draft_style', v_style, 'wheel', (select draft_wheel from public.leagues where id = r.league_id),$b$);

-- ---------- League copies ----------

select pg_temp.edit('league_backups.tables()', $a$(21, 'injury_draft_gymnasts', 'league_id = $1')$a$, $b$(21, 'injury_draft_gymnasts', 'league_id = $1'),
           (22, 'live_draft_spins', 'league_id = $1')$b$);
-- Someone who has deleted their account since the copy: their spins stay out, or the league couldn't come back.
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', '''live_draft_seats'', ''live_draft_picks'',', '''live_draft_seats'', ''live_draft_picks'', ''live_draft_spins'',');
notify pgrst, 'reload schema';
commit;
