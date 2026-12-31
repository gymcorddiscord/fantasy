-- Same school: in a league with a school wheel, a new gymnast comes from the same school as the one she replaces, and nobody spins for her.
--
--   * It's for leagues that drafted on the site with a school wheel, once their draft is done, and for leagues that drafted somewhere else
--     with leagues.trade_wheel = 'school', once Week 1 locks (before that, teams still fill in who they drafted).
--     A gymnast wheel still spins for new gymnasts (20270425_trade_wheel.sql), and theme rounds keep their themes (20270416_round_themes.sql).
--   * An open spot remembers the school of whoever left it (public.school_spots), so dropping someone first doesn't get around it.
--     A spot that never had anyone can go to anyone.
--   * When nobody else from that school is left for a team, not counting anyone who's out for the season, it can add anyone. The spot then goes by its new gymnast.
--   * It covers waivers, trade requests, late adds, roster changes before Week 1, the injury draft and partner swaps. The league host can still move anyone by hand.
--
-- Needs 20270425_trade_wheel and 20270427_waivers_keep_going. Nothing changes for leagues without a school wheel. Goes before the site and the bot. Slow drafts can go on.
-- Undo: 20270507_same_school_UNDO.sql.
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

-- Open spots that need someone from a school. Only the triggers below write it.
create table public.school_spots (
    id bigint generated always as identity primary key,
    league_id bigint not null references public.leagues (id) on delete cascade,
    league_member_id bigint not null references public.league_members (id) on delete cascade,
    ncaa_team_id bigint not null references public.ncaa_teams (id),
    gymnast_id bigint not null references public.gymnasts (id) on delete cascade   -- who left it
);
create index school_spots_member on public.school_spots (league_member_id);
create index school_spots_league on public.school_spots (league_id);
alter table public.school_spots enable row level security;
revoke all on public.school_spots from public, anon, authenticated;
grant select on public.school_spots to authenticated;
create policy "Only signed-in members can read" on public.school_spots for select to authenticated using ((select public.may_read_leagues()));

create function public.same_school_rule(p_league bigint)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select coalesce((select l.alias_mode is null and l.round_themes is null
                            and case when l.draft_style = 'previously_drafted' then l.trade_wheel = 'school' and (public.rosters_locked() or coalesce(l.placeholders, false))
                                     else l.draft_wheel = 'school' and l.autodraft_completed_at is not null end
                       from public.leagues l where l.id = p_league), false)
$$;

-- Whether a team could still get someone else from this school. p_drops are gymnasts it's about to drop, and p_not can't be the one.
create function public.school_left(p_member bigint, p_school bigint, p_not bigint[], p_drops bigint[])
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select public.theme_left(l.id, m.id, array(select g.id from public.gymnasts g where g.ncaa_team_id = p_school and g.id <> all (p_not)),
                             public.theme_pool(l.pool_limit), coalesce(public.pool_has(l.pool_limit, 'one_per_school'), false), public.theme_not(m.id), p_drops)
      from public.league_members m join public.leagues l on l.id = m.league_id where m.id = p_member
$$;

-- Why this team can't make this trade, or null when it can.
create function public.school_problem(p_member bigint, p_adds bigint[], p_drops bigint[])
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_from bigint[] := array(select g.ncaa_team_id from public.gymnasts g where g.id = any (p_drops) and g.ncaa_team_id is not null);   -- the schools of who goes
    v_open bigint[] := array(select s.ncaa_team_id from public.school_spots s where s.league_member_id = p_member);                      -- and of spots that are open already
    v_gone bigint[] := array(select s.gymnast_id from public.school_spots s where s.league_member_id = p_member) || p_drops || p_adds;
    v_room int;
    v_free int;
    v_rest int := 0;      -- adds nobody they replace is from the same school as
    v_other int := 0;     -- the ones among them that no open spot asks for either
    v_wild int;
    v_school bigint;
    v_at int;
    g bigint;
begin
    select l.roster_size - (select count(*) from public.roster_gymnasts r where r.league_member_id = p_member and r.gymnast_id <> all (p_drops)) into v_room
      from public.league_members m join public.leagues l on l.id = m.league_id where m.id = p_member;
    -- Too many gymnasts is for the roster's own rules to say.
    if cardinality(p_adds) > v_room then return null; end if;
    v_free := greatest(0, v_room - cardinality(v_from) - cardinality(v_open));
    foreach g in array p_adds loop
        select ncaa_team_id into v_school from public.gymnasts where id = g;
        v_at := array_position(v_from, v_school);
        if v_at is not null then
            v_from := v_from[:v_at - 1] || v_from[v_at + 1:];
            continue;
        end if;
        v_rest := v_rest + 1;
        v_at := array_position(v_open, v_school);
        if v_at is null then v_other := v_other + 1; else v_open := v_open[:v_at - 1] || v_open[v_at + 1:]; end if;
    end loop;
    if v_rest = 0 then return null; end if;
    select count(*) into v_wild from unnest(v_from) s where not public.school_left(p_member, s, v_gone, p_drops);
    -- Everyone who goes is replaced first. Only more adds than drops go to open spots.
    if v_rest <= v_wild + greatest(0, cardinality(p_adds) - cardinality(p_drops))
       and (v_other <= v_wild + v_free
            or v_other <= v_wild + v_free + (select count(*) from unnest(v_open) s where not public.school_left(p_member, s, v_gone, p_drops))) then
        return null;
    end if;
    if cardinality(p_adds) = 1 and cardinality(p_drops) = 1 then
        return (select 'Pick someone from ' || t.short_name || ', the same school as ' || x.first_name || ' ' || x.last_name from public.gymnasts x join public.ncaa_teams t on t.id = x.ncaa_team_id where x.id = p_drops[1]);
    elsif cardinality(p_drops) = 0 then
        return 'That open spot needs someone from ' || (select string_agg(t.short_name, ' or ' order by t.short_name) from public.ncaa_teams t where t.id = any (v_open));
    end if;
    return 'Everyone you add has to come from the same school as the gymnast she replaces';
end $$;

-- Themes and schools are checked in the same places, and a league never has both.
select pg_temp.edit('public.theme_problem(bigint, bigint[], bigint[])', '    if cardinality(p_adds) = 0 or not exists', '    if cardinality(p_adds) > 0 and public.same_school_rule((select league_id from public.league_members where id = p_member)) then
        return public.school_problem(p_member, p_adds, p_drops);
    end if;
    if cardinality(p_adds) = 0 or not exists');
select pg_temp.edit('public.theme_plan_set(bigint, bigint[], bigint[])', '    if cardinality(p_adds) = 0 or not exists', '    if cardinality(p_adds) > 0 and public.same_school_rule((select league_id from public.league_members where id = p_member)) then
        if public.school_problem(p_member, p_adds, p_drops) is not null then raise exception ''%.'', public.school_problem(p_member, p_adds, p_drops) using errcode = ''check_violation''; end if;
        -- They come in one at a time. The first shouldn''t have to wait for the others, and whoever just went doesn''t count as left in the draft pool.
        perform set_config(''gymcord.school_adds'', (p_adds || p_drops)::text, true);
        return;
    end if;
    if cardinality(p_adds) = 0 or not exists');
select pg_temp.edit('public.validate_waiver_claim()', 'if v_league.round_themes is not null and (tg_op', 'if (v_league.round_themes is not null or public.same_school_rule(v_league.id)) and (tg_op');
select pg_temp.edit('public.commissioner_roster_move(bigint, jsonb, text)', '    v_tx := public.begin_roster_tx(', '    perform set_config(''gymcord.any_school'', ''on'', true);
    v_tx := public.begin_roster_tx(');

-- Whoever goes leaves her school behind on the spot.
create function public.leave_school_spot()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    -- The team may be going too.
    if public.same_school_rule(old.league_id) and exists (select 1 from public.league_members where id = old.league_member_id) then
        insert into public.school_spots (league_id, league_member_id, ncaa_team_id, gymnast_id)
        select old.league_id, old.league_member_id, g.ncaa_team_id, g.id from public.gymnasts g where g.id = old.gymnast_id and g.ncaa_team_id is not null;
    end if;
    return null;
end $$;
create trigger school_spots_left after delete on public.roster_gymnasts for each row execute function public.leave_school_spot();

-- Whoever really joined, all at once. An upsert that changes nothing, or a new roster order, isn't in here, so it can't use up a spot.
create function public.guard_same_school()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    m record;
    g bigint;
    v_spot bigint;
    v_others int;
    v_gone bigint[];
    v_over int;
begin
    for m in select a.league_member_id as id, a.league_id, array_agg(a.gymnast_id) as adds from joined a
              where public.same_school_rule(a.league_id) group by 1, 2 order by 1 loop
        -- Two adds at the same moment take turns, so they see each other.
        perform 1 from public.league_members where id = m.id for update;
        continue when not exists (select 1 from public.school_spots where league_member_id = m.id);
        v_gone := array(select gymnast_id from public.school_spots where league_member_id = m.id) || m.adds
               || coalesce(nullif(current_setting('gymcord.school_adds', true), '')::bigint[], '{}');
        v_others := 0;
        foreach g in array m.adds loop
            delete from public.school_spots where id = (select s.id from public.school_spots s join public.gymnasts x on x.id = g
                                                         where s.league_member_id = m.id and s.ncaa_team_id = x.ncaa_team_id order by s.gymnast_id = g desc, s.id desc limit 1)
            returning id into v_spot;
            if v_spot is null then v_others := v_others + 1; end if;
        end loop;
        -- Then spots whose school has nobody left. The rest have to fit in spots that never had anyone.
        if v_others > 0 then
            delete from public.school_spots where id in (select s.id from public.school_spots s where s.league_member_id = m.id
                                                            and not public.school_left(m.id, s.ncaa_team_id, v_gone, '{}') order by s.id desc limit v_others);
        end if;
        select (select count(*) from public.roster_gymnasts r where r.league_member_id = m.id) + (select count(*) from public.school_spots s where s.league_member_id = m.id) - l.roster_size into v_over
          from public.leagues l where l.id = m.league_id;
        continue when v_over <= 0;
        if coalesce(current_setting('gymcord.any_school', true), '') = 'on' or coalesce(current_setting('gymcord.team_back', true), '') = 'on' then
            delete from public.school_spots where id in (select s.id from public.school_spots s where s.league_member_id = m.id order by s.id desc limit v_over);
        else
            raise exception 'That open spot needs someone from %.', (select string_agg(distinct t.short_name, ' or ') from public.school_spots s join public.ncaa_teams t on t.id = s.ncaa_team_id where s.league_member_id = m.id) using errcode = 'check_violation';
        end if;
    end loop;
    return null;
end $$;
create trigger school_spots_joined after insert on public.roster_gymnasts referencing new table as joined for each statement execute function public.guard_same_school();

-- Leaving a drafted school league and joining again would give a team without any of this, so before Week 1 it needs the league host too, like it does after.
select pg_temp.edit('public.log_member_left()', 'if auth.uid() = old.user_id and public.rosters_locked()', 'if auth.uid() = old.user_id and (public.rosters_locked() or public.same_school_rule(old.league_id))');

-- A league that drafts again, or changes how teams add a gymnast, starts without any.
create function public.clear_school_spots()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    delete from public.school_spots where league_id = new.id;
    return null;
end $$;
create trigger leagues_clear_school_spots after update of autodraft_completed_at, draft_wheel, trade_wheel, round_themes, alias_mode on public.leagues
    for each row when ((new.autodraft_completed_at is null, new.draft_wheel, new.trade_wheel, new.round_themes is null, new.alias_mode is null)
                       is distinct from (old.autodraft_completed_at is null, old.draft_wheel, old.trade_wheel, old.round_themes is null, old.alias_mode is null))
    execute function public.clear_school_spots();

-- Only a gymnast wheel spins for trades now.
create or replace function public.trade_wheel_of(p_league bigint)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    -- In an alias league players pick aliases, and a spin would say who one is.
    -- With theme rounds a replacement has to fit the theme of her round. A spin on top of that could land on nobody who does.
    -- In a school league she comes from the same school (20270507_same_school.sql).
    select case when l.alias_mode is not null or l.round_themes is not null then null
                else nullif(case when l.draft_style = 'previously_drafted' then l.trade_wheel else l.draft_wheel end, 'school') end
      from public.leagues l where l.id = p_league
$$;
update public.trade_spins s set ended_at = now() where ended_at is null and gymnast_id is null;
delete from public.trade_spin_holds where wheel = 'school';

-- Smaller rosters have fewer open spots, so the newest ones over that are gone.
create function public.trim_school_spots()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    delete from public.school_spots where id in (
        select x.id from (select s.id, row_number() over (partition by s.league_member_id order by s.id) as n,
                                 (select count(*) from public.roster_gymnasts r where r.league_member_id = s.league_member_id) as has
                            from public.school_spots s where s.league_id = new.id) x
         where x.has + x.n > new.roster_size);
    return null;
end $$;
create trigger leagues_trim_school_spots after update of roster_size on public.leagues
    for each row when (new.roster_size < old.roster_size) execute function public.trim_school_spots();
revoke all on function public.trim_school_spots() from public, anon, authenticated;
revoke all on function public.same_school_rule(bigint), public.school_left(bigint, bigint, bigint[], bigint[]), public.school_problem(bigint, bigint[], bigint[]),
    public.leave_school_spot(), public.guard_same_school(), public.clear_school_spots() from public, anon, authenticated;

-- ---------- League copies ----------
select pg_temp.edit('league_backups.tables()', $a$(3, 'league_aliases', 'league_id = $1')$a$, $b$(29, 'school_spots', 'league_id = $1'),
           (3, 'league_aliases', 'league_id = $1')$b$);
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', $a$'waiver_claims', 'trade_spins',$a$, $b$'waiver_claims', 'school_spots', 'trade_spins',$b$);
notify pgrst, 'reload schema';
commit;
