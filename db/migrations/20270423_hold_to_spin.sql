-- Hold to spin: how long someone holds the Spin button changes where the wheel stops.
--
--   * Pressing (live_draft_hold) puts what's on the wheel in a new random order and draws a little luck. Both are saved in
--     live_draft_holds before the page hears anything, and nothing ever sends the luck out before the wheel has been let go.
--   * Letting go (live_draft_spin, live_draft_spin_theme) sends only how long it was held, in milliseconds. The database works out
--     where that is on the wheel, adds the luck, and saves the spin as before: one per pick.
--   * Pressing again, refreshing or losing the connection keeps the same order and the same luck. Someone who presses and never
--     lets go gets what the full 8 seconds gives.
--   * Nobody can see the order before they press, so a tap or a guess is a fair draw. Perfect timing by a script
--     lands on one school of 61 in 2.4% of spins instead of 1.6%, and can rule out about a third of the wheel.
--   * An open page from before this calls live_draft_spin without a hold time and gets a fair draw, like the site's own spins.
--   * A gymnast wheel shows up to 120 of the gymnasts who are left, drawn at random at the press. Everyone has the same chance.
--
-- The wheel turns for 4 seconds, so a spin adds 7 seconds to the clock instead of 6, and holding doesn't cost time either.
-- Run it while no live draft is running, before the site. Slow drafts can go on. Undo: 20270423_hold_to_spin_UNDO.sql.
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

-- These are replaced as a whole, so they have to be the ones this file was written for.
do $$ begin
    if exists (select 1 from (values
            ('live_draft_draw', 'dffa49e5722c61d475f5e8eff28275fb'), ('live_draft_spin', '512930cc4dcce41ba1f6b624ee766817'), ('live_draft_spin_view', '54a0885c9b4c1d34f562b6af5cdcc512'),
            ('live_draft_draw_theme', 'ee4927b813622b135a950584a9a10729'), ('live_draft_spin_theme', 'ce2c78f611db524126a4deef28bfb38b')) x (fn, was)
        where x.was is distinct from (select string_agg(md5(p.prosrc), ',') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.fn)) then
        raise exception 'The wheel has changed. Check it, then update this file.';
    end if;
end $$;

-- A press that hasn't been let go yet. The luck is a secret until then.
create table public.live_draft_holds (
    league_id bigint not null references public.leagues (id) on delete cascade,
    n int not null,                                            -- the pick it's for, counting from 0
    theme boolean not null,                                    -- the wheel for the round's theme
    ring bigint[] not null,                                    -- schools, gymnasts or rows of round_themes, in the order they go by
    choices int not null,                                      -- how many there were to choose from
    luck int not null,                                         -- how many places it moves on after letting go
    pressed_at timestamptz not null default clock_timestamp(),
    primary key (league_id, n, theme)
);
-- Only the functions below read and write it.
alter table public.live_draft_holds enable row level security;
revoke all on public.live_draft_holds from public, anon, authenticated;

alter table public.live_draft_spins
    add column ring bigint[],   -- a gymnast wheel's order; a school wheel's is in options
    add column hold int,        -- how long it was held (ms)
    add column luck int;
alter table public.live_drafts add column theme_spin jsonb;   -- the same three for the newest theme

-- How many places luck moves a wheel of this size: 20 at most either way, and always over about two thirds of the wheel.
-- On a wheel of 5 or fewer it can be any of them, so timing gains nothing there.
create function public.wheel_luck(p_size int) returns int language sql volatile set search_path to 'public', 'pg_temp' as $$
    -- gen_random_uuid() comes from the system's secure random numbers, so nobody can work it out.
    select (('x' || substr(md5(gen_random_uuid()::text), 1, 15))::bit(60)::bigint % w)::int - (w - 1) / 2
      from (select least(41, greatest(ceil(p_size * 2 / 3.0)::int, least(p_size, 5), 1)) w) x
$$;

-- How far a wheel has gone after being held this long (ms), in places. The page shows the same: held() in lib/wheel.ts.
create function public.wheel_held(p_hold int) returns int language sql immutable set search_path to 'public', 'pg_temp' as $$
    select round(4.6 * p_hold / 1000.0 + 0.4 * (p_hold / 1000.0) * (p_hold / 1000.0))::int
$$;

-- What this team's wheel can land on now: schools or gymnasts. Someone out for the season is only on it when nobody else is.
create function public.wheel_choices(p_league bigint, p_team bigint, p_wheel text) returns bigint[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    with w as materialized (select * from public.wheel_gymnasts(p_league, p_team)),
         x as (select distinct case when p_wheel = 'school' then w.school else w.id end as id from w where not w.out_long or not exists (select 1 from w y where not y.out_long))
    select coalesce(array_agg(x.id), '{}') from x where x.id is not null
$$;

-- After an undo the spin stays, unless that school has nobody left by now.
create function public.live_draft_spin_stands(p_league bigint, p_team bigint, p_n int) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select exists (select 1 from public.live_draft_spins s, public.wheel_gymnasts(p_league, p_team) g
                    where s.league_id = p_league and s.n = p_n
                      and case when s.gymnast_id is null then g.school = s.ncaa_team_id and (not g.out_long or (select wheel_ready_only from public.leagues where id = p_league) is not true or not exists (select 1 from public.wheel_gymnasts(p_league, p_team) y where not y.out_long)) else g.id = s.gymnast_id end)
$$;

-- Mixes them up. A wheel with hundreds of gymnasts gets 120 of them: more than anyone can pass by holding.
create function public.wheel_ring(p_choices bigint[]) returns bigint[] language sql volatile set search_path to 'public', 'pg_temp' as $$
    select coalesce(array_agg(x.id), '{}') from (select id from unnest(p_choices) id order by gen_random_uuid() limit 120) x
$$;

-- Lets go of the wheel for the turn that's on: the saved press, or a new one when there wasn't any (the site's own spins and pages from before this).
-- p_hold is what the page says. It can't be longer than the time since the press, and a press left alone for half a minute counts as the full 8 seconds.
-- Only call it with the league locked.
create function public.wheel_let_go(p_league bigint, p_n int, p_theme boolean, p_choices bigint[], p_hold int,
                                    out won bigint, out ring bigint[], out choices int, out hold int, out luck int)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    h public.live_draft_holds;
    v_since int;
    v_at int;
    v_size int;
begin
    if coalesce(cardinality(p_choices), 0) = 0 then return; end if;
    delete from public.live_draft_holds x where x.league_id = p_league and x.n = p_n and x.theme = p_theme returning * into h;
    if h.ring && p_choices then
        v_since := least(3600000, greatest(0, extract(epoch from clock_timestamp() - h.pressed_at) * 1000));
        hold := case when v_since > 30000 then 8000 else least(v_since, greatest(coalesce(p_hold, 8000), 0), 8000) end;
        ring := h.ring;
        choices := h.choices;
        luck := h.luck;
    else
        ring := public.wheel_ring(p_choices);
        choices := cardinality(p_choices);
        luck := public.wheel_luck(cardinality(ring));
        hold := abs(('x' || substr(md5(gen_random_uuid()::text), 1, 7))::bit(28)::int) % 3000;
    end if;
    v_size := cardinality(ring);
    v_at := public.wheel_held(hold);
    -- Someone on it can have gotten hurt since the press. Then it's the next one.
    for i in 1 .. v_size loop
        won := ring[((v_at + luck) % v_size + v_size) % v_size + 1];
        exit when won = any (p_choices);
        luck := luck + 1;
    end loop;
end $$;

-- The spin for the turn that's on, drawn now if there isn't one yet. Only call it with the league locked.
drop function public.live_draft_draw(bigint, boolean);
create function public.live_draft_draw(p_league bigint, p_by_site boolean, p_hold int default null)
returns public.live_draft_spins language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    s public.live_draft_spins;
    v_team bigint;
    r record;
begin
    select * into d from public.live_drafts where league_id = p_league;
    d.wheel := public.live_draft_wheel(d, d.n);
    v_team := public.live_draft_team(d, d.n);
    if d.wheel is null or d.phase <> 'live' or v_team is null then return null; end if;
    if public.live_draft_spin_stands(p_league, v_team, d.n) then
        select * into s from public.live_draft_spins where league_id = p_league and n = d.n;
        return s;
    end if;
    delete from public.live_draft_spins where league_id = p_league and n = d.n;
    select * into r from public.wheel_let_go(p_league, d.n, false, public.wheel_choices(p_league, v_team, d.wheel), p_hold);
    if r.won is null then return null; end if;
    insert into public.live_draft_spins (league_id, n, league_member_id, ncaa_team_id, gymnast_id, options, ring, choices, hold, luck, by_site)
    values (p_league, d.n, (select id from public.league_members where id = v_team),
            case when d.wheel = 'school' then r.won else (select ncaa_team_id from public.gymnasts where id = r.won) end,
            case when d.wheel <> 'school' then r.won end,
            case when d.wheel = 'school' then r.ring else '{}' end, case when d.wheel <> 'school' then r.ring end,
            r.choices, r.hold, r.luck, p_by_site)
    returning * into s;
    return s;
end $$;

-- Draws the theme for the round that's on, if nobody has. Only call it with the league locked. True when it drew one.
drop function public.live_draft_draw_theme(bigint);
create function public.live_draft_draw_theme(p_league bigint, p_hold int default null)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    r record;
begin
    if not public.round_unspun(p_league) then return false; end if;
    select * into d from public.live_drafts where league_id = p_league;
    select * into r from public.wheel_let_go(p_league, d.n, true, public.themes_left(p_league), p_hold);
    update public.live_drafts set theme_order = theme_order || r.won::int, theme_at = clock_timestamp(),
                                  theme_spin = jsonb_build_object('ring', r.ring, 'hold', r.hold, 'luck', r.luck) where league_id = p_league;
    return true;
end $$;

create function public.themes_left(p_league bigint) returns bigint[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select array_agg(i - 1) from public.leagues l, public.live_drafts d, jsonb_array_elements(l.round_themes) with ordinality e(x, i)
     where l.id = p_league and d.league_id = p_league and (i - 1)::int <> all (d.theme_order)
$$;

-- Who can spin now, the same for pressing and letting go. Locks the league.
create function public.live_draft_spinner(p_league bigint, p_n int, p_theme boolean)
returns public.live_drafts language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
begin
    d := public.live_draft_lock(p_league, false);
    if d.phase <> 'live' then raise exception 'The draft isn''t running' using errcode = 'check_violation'; end if;
    if not p_theme then
        if public.round_unspun(p_league) then raise exception 'Spin for this round''s theme first' using errcode = 'check_violation'; end if;
        d.wheel := public.live_draft_wheel(d, d.n);
        if d.wheel is null then raise exception 'This draft doesn''t have a wheel' using errcode = 'check_violation'; end if;
    end if;
    if p_n is distinct from d.n then
        raise exception 'That turn is over. Check who''s up now.' using errcode = 'check_violation';
    end if;
    -- The league host can spin for the theme for someone who's away, like picking for them.
    if not exists (select 1 from public.league_members where id = public.live_draft_team(d, d.n) and user_id = auth.uid())
       and not (p_theme and public.is_commissioner(p_league)) then
        raise exception 'It''s not your turn yet' using errcode = '42501';
    end if;
    if d.paused_ms is not null then raise exception 'The draft is paused' using errcode = 'check_violation'; end if;
    return d;
end $$;

-- Pressing the button. It says what goes by and in which order, and how long ago this turn's first press was. It never says there's luck waiting, or how much.
-- 'spun' is true when this turn has its spin already.
create function public.live_draft_hold(p_league bigint, p_n int, p_theme boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    h public.live_draft_holds;
    v_team bigint;
    v_choices bigint[];
begin
    p_theme := coalesce(p_theme, false);
    d := public.live_draft_spinner(p_league, p_n, p_theme);
    v_team := public.live_draft_team(d, d.n);
    if (case when p_theme then not public.round_unspun(p_league) else public.live_draft_spin_stands(p_league, v_team, d.n) end) then
        return jsonb_build_object('spun', true);
    end if;
    select * into h from public.live_draft_holds x where x.league_id = p_league and x.n = d.n and x.theme = p_theme;
    if not found then
        v_choices := case when p_theme then public.themes_left(p_league) else public.wheel_choices(p_league, v_team, d.wheel) end;
        if coalesce(cardinality(v_choices), 0) = 0 then raise exception 'There''s nobody left on the wheel' using errcode = 'check_violation'; end if;
        h.ring := public.wheel_ring(v_choices);
        insert into public.live_draft_holds (league_id, n, theme, ring, choices, luck)
        values (p_league, d.n, p_theme, h.ring, cardinality(v_choices), public.wheel_luck(cardinality(h.ring)))
        returning * into h;
        -- Time to hold it. Letting go gives back what wasn't used.
        update public.live_drafts set turn_ends_at = turn_ends_at + interval '8 seconds', auto_at = auto_at + interval '8 seconds' where league_id = p_league;
    end if;
    return jsonb_build_object('spun', false, 'ring', to_jsonb(h.ring), 'ago', greatest(0, floor(extract(epoch from clock_timestamp() - h.pressed_at) * 1000)));
end $$;

-- Watching the wheel doesn't cost anyone time: 7 seconds, without what's left of the 8 for holding it. p_pressed is when it was pressed, if it was.
create function public.live_draft_spin_time(p_league bigint, p_pressed timestamptz)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts set turn_ends_at = turn_ends_at + x.more, auto_at = auto_at + x.more
      from (select interval '7 seconds' - case when p_pressed is null then interval '0' else greatest(interval '0', p_pressed + interval '8 seconds' - clock_timestamp()) end as more) x
     where league_id = p_league
$$;

-- Letting go. A second time gets the same spin.
drop function public.live_draft_spin(bigint, int, int, int);
create function public.live_draft_spin(p_league bigint, p_n int, p_have int default null, p_undos int default null, p_hold int default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    s public.live_draft_spins;
    v_team bigint;
    v_new boolean;
    v_pressed timestamptz;
begin
    d := public.live_draft_spinner(p_league, p_n, false);
    v_team := public.live_draft_team(d, d.n);
    v_new := not exists (select 1 from public.live_draft_spins where league_id = p_league and n = d.n);
    v_pressed := (select pressed_at from public.live_draft_holds where league_id = p_league and n = d.n and not theme);
    s := public.live_draft_draw(p_league, false, p_hold);
    if s.league_id is null then raise exception 'There''s nobody left on the wheel' using errcode = 'check_violation'; end if;
    if s.gymnast_id is not null then
        perform public.live_draft_apply(p_league, s.gymnast_id, false, false);
        update public.live_draft_seats set missed = 0 where league_member_id = v_team;
        v_pressed := null;   -- the next player has a new clock
    end if;
    if v_new then perform public.live_draft_spin_time(p_league, v_pressed); end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

drop function public.live_draft_spin_theme(bigint, int, int, int);
create function public.live_draft_spin_theme(p_league bigint, p_n int, p_have int default null, p_undos int default null, p_hold int default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    v_pressed timestamptz;
begin
    d := public.live_draft_spinner(p_league, p_n, true);
    v_pressed := (select pressed_at from public.live_draft_holds where league_id = p_league and n = d.n and theme);
    if public.live_draft_draw_theme(p_league, p_hold) then perform public.live_draft_spin_time(p_league, v_pressed); end if;
    return public.live_draft_view(p_league, p_have, p_undos);
end $$;

-- The newest spin, for every page to show, with how it was held and where luck moved it. A press that isn't let go yet stays out of it.
-- 'ago' is how long since, so a page that opens later doesn't spin it again. The gymnasts who went by are only sent while someone could still be watching.
create or replace function public.live_draft_spin_view(p_league bigint, p_n int)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select jsonb_build_object('n', s.n, 'team', s.league_member_id, 'school', s.ncaa_team_id, 'gymnast', s.gymnast_id, 'options', to_jsonb(s.options),
                              'choices', s.choices, 'hold', s.hold, 'luck', s.luck, 'ring', case when s.spun_at > clock_timestamp() - case when (select slow from public.live_drafts where league_id = p_league) then interval '90 seconds' else interval '30 seconds' end then to_jsonb(s.ring) end,
                              'ago', greatest(0, floor(extract(epoch from clock_timestamp() - s.spun_at) * 1000)))
      from public.live_draft_spins s where s.league_id = p_league and s.n <= p_n order by s.n desc limit 1
$$;

revoke all on function public.wheel_luck(int), public.wheel_held(int), public.wheel_choices(bigint, bigint, text), public.live_draft_spin_stands(bigint, bigint, int), public.wheel_ring(bigint[]),
    public.wheel_let_go(bigint, int, boolean, bigint[], int), public.live_draft_draw(bigint, boolean, int), public.live_draft_draw_theme(bigint, int), public.themes_left(bigint),
    public.live_draft_spinner(bigint, int, boolean), public.live_draft_hold(bigint, int, boolean), public.live_draft_spin_time(bigint, timestamptz),
    public.live_draft_spin(bigint, int, int, int, int), public.live_draft_spin_theme(bigint, int, int, int, int), public.live_draft_spin_view(bigint, int)
    from public, anon, authenticated;
grant execute on function public.live_draft_hold(bigint, int, boolean), public.live_draft_spin(bigint, int, int, int, int), public.live_draft_spin_theme(bigint, int, int, int, int) to authenticated;

-- ---------- The rest of the draft ----------

-- A canceled draft's presses mustn't come back in the next one.
select pg_temp.edit('public.live_draft_begin(bigint)', '    delete from public.live_draft_spins where league_id = p_league;
', '    delete from public.live_draft_spins where league_id = p_league;
    delete from public.live_draft_holds where league_id = p_league;
');
select pg_temp.edit('public.live_draft_autopick(bigint)', 'turn_ends_at = turn_ends_at + interval ''6 seconds'', auto_at = auto_at + interval ''6 seconds''', 'turn_ends_at = turn_ends_at + interval ''7 seconds'', auto_at = auto_at + interval ''7 seconds''');
select pg_temp.edit('public.live_draft_view(bigint, integer, integer)', $e$        'theme_ago', case when l.themes_spun$e$, $e$        'theme_spin', case when l.themes_spun and cardinality(d.theme_order) > 0 then d.theme_spin end,
        'theme_ago', case when l.themes_spun$e$);
select pg_temp.edit('public.draft_watch(text, integer, integer)', $e$        'theme_ago', case when l.themes_spun$e$, $e$        'theme_spin', case when l.themes_spun and cardinality(d.theme_order) > 0 then d.theme_spin end,
        'theme_ago', case when l.themes_spun$e$);

-- ---------- League copies ----------

select pg_temp.edit('league_backups.tables()', $e$(22, 'live_draft_spins', 'league_id = $1')$e$, $e$(22, 'live_draft_spins', 'league_id = $1'),
           (27, 'live_draft_holds', 'league_id = $1')$e$);
notify pgrst, 'reload schema';
commit;
