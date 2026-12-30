-- Typing a meet's scores in by hand, for when Road to Nationals (RTN) is late, down or missing one.
--   * Admins can, and so can people the site's owner gives access to (role 'scorer'). Those also play, so they can add what's
--     missing and fix what was typed, but can't change a score that RTN, a file or an admin gave. A sheet closes for them
--     once RTN has the whole meet, and after 3 days at the latest, so nobody adds to a week that's long over.
--   * Who typed what is kept in typed_scores.
--   * A meet opens 5 minutes before it starts. One without a time opens when its day starts.
--   * A score belongs to one gymnast, event and meet date, so a typed one and RTN's are the same row and never count twice.
--   * When RTN has a different score than the typed one, RTN's counts and the typed one is remembered, so the page can say so.
--   * When an admin changes a score RTN already gave, theirs stays until RTN itself changes its mind.
--   * A meet with scores keeps its date: they're filed under it, so moving it would leave them behind.
--   * Adding a meet in Admin works again: it numbered the meet itself, which this table doesn't allow, and left out the week.
begin;
set local lock_timeout = '3s';
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.scores
    add column typed_score numeric,  -- what an admin typed. Null for a score nobody typed.
    add column source_score numeric, -- what RTN or a file says, once it says something about a typed score
    add column typed_at timestamptz; -- set by admin_type_score() alone, which is how the trigger tells it from RTN

create function public.keep_typed_score() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
    if old.typed_at is null or new.typed_at is distinct from old.typed_at
       or new.source_score is distinct from old.source_score or new.score is not distinct from old.score then
        return new;
    elsif new.score = old.source_score then
        return null; -- the same score the admin already corrected
    end if;
    new.source_score := new.score;
    return new;
end $$;
revoke all on function public.keep_typed_score() from public, anon, authenticated;
create trigger keep_typed_score before update on public.scores for each row execute function public.keep_typed_score();

/* When a meet's score sheet opens. Admins type the time themselves, so "7 PM" and "7:00 p.m." count too. */
create function public.score_sheet_opens_at(p_date date, p_time text) returns timestamptz
language sql immutable set search_path to 'public', 'pg_temp' as $$
    select coalesce(
        (select (p_date + make_time(t[1]::int % 12 + case lower(t[3]) when 'p' then 12 else 0 end, coalesce(t[2], '0')::int, 0)) at time zone 'America/New_York' - interval '5 minutes'
           from regexp_match(p_time, '\m(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m', 'i') t where t is not null),
        p_date::timestamp at time zone 'America/New_York')
$$;

create table public.typed_scores (
    id bigint generated always as identity primary key,
    typed_at timestamptz not null default clock_timestamp(),
    user_id uuid references public.profiles (id) on delete set null,
    meet_id bigint references public.ncaa_meets (id) on delete set null,
    gymnast_id bigint not null references public.gymnasts (id) on delete cascade,
    event text not null,
    score numeric -- null when it was taken away
);
create index on public.typed_scores (user_id, typed_at);
create index on public.typed_scores (gymnast_id, event, meet_id, id);
alter table public.typed_scores enable row level security;
revoke all on public.typed_scores from public, anon, authenticated;

create function public.can_type_scores() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select coalesce(public.is_admin(auth.uid())
        or (exists (select 1 from public.profiles where id = auth.uid() and role = 'scorer') and public.may_read_leagues()), false)
$$;
/* Closed again for people who aren't admins. */
create function public.score_sheet_over(p_meet bigint) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select now() > public.score_sheet_opens_at(m.meet_date, m.meet_time) + interval '3 days'
        or exists (select 1 from public.rtn_meet_sync x where x.meet_id = m.id and x.done)
      from public.ncaa_meets m where m.id = p_meet
$$;
revoke all on function public.score_sheet_opens_at(date, text), public.can_type_scores(), public.score_sheet_over(bigint) from public, anon, authenticated;

/* One score for one gymnast at one meet. Null takes a typed score away again, and brings RTN's back if there is one. */
create function public.admin_type_score(p_meet bigint, p_gymnast bigint, p_event text, p_score numeric) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' set lock_timeout to '3s' as $$
declare
    m public.ncaa_meets;
    s public.scores;
    v_team bigint;
    v_was numeric;
    v_admin boolean := public.is_admin(auth.uid());
begin
    if not public.can_type_scores() then
        raise exception 'You don''t have access to type in scores' using errcode = '42501';
    end if;
    select * into m from public.ncaa_meets where id = p_meet;
    select g.ncaa_team_id into v_team from public.gymnasts g
      join public.ncaa_meet_teams t on t.ncaa_team_id = g.ncaa_team_id and t.meet_id = p_meet
     where g.id = p_gymnast;
    if m.id is null or v_team is null then
        raise exception 'Her school isn''t in this meet' using errcode = 'check_violation';
    elsif p_event is null or p_event not in ('vault', 'bars', 'beam', 'floor') then
        raise exception 'That isn''t an event' using errcode = 'check_violation';
    -- The real time, never a test date: both sites share these scores.
    elsif now() < public.score_sheet_opens_at(m.meet_date, m.meet_time) then
        raise exception 'This meet hasn''t started yet' using errcode = 'check_violation';
    elsif p_score is not null and not (p_score > 0 and p_score <= 10 and p_score = round(p_score, 4)) then
        raise exception 'A score is between 0 and 10' using errcode = 'check_violation';
    end if;

    -- Waits for anyone else saving the same score, RTN's loader included, so the checks below see what they saved.
    select * into s from public.scores where gymnast_id = p_gymnast and event = p_event and meet_date = m.meet_date for update;
    v_was := s.score;
    if not v_admin then
        if s.id is not null and (s.typed_at is null or s.source_score is not null) then
            raise exception 'Road to Nationals already gave this score' using errcode = 'check_violation';
        elsif public.score_sheet_over(p_meet) then
            raise exception 'This meet''s scores are closed' using errcode = 'check_violation';
        elsif s.id is not null and (select public.is_admin(t.user_id) from public.typed_scores t
                where t.gymnast_id = p_gymnast and t.event = p_event and t.meet_id = p_meet order by t.id desc limit 1) then
            raise exception 'An admin set this score' using errcode = 'check_violation';
        elsif (select count(*) from public.typed_scores where user_id = auth.uid() and typed_at > now() - interval '1 day') >= 3000 then
            raise exception 'That''s the most scores one person can type in a day' using errcode = 'check_violation';
        end if;
    end if;

    if p_score is null then
        delete from public.scores
         where gymnast_id = p_gymnast and event = p_event and meet_date = m.meet_date and typed_at is not null and source_score is null;
        if not found then
            update public.scores set score = source_score, typed_score = null, source_score = null, typed_at = null
             where gymnast_id = p_gymnast and event = p_event and meet_date = m.meet_date and typed_at is not null;
        end if;
    else
        insert into public.scores as x
            (gymnast_id, event, season_year, week_number, score, meet_date, meet_name, opponent, location, typed_score, typed_at)
        select p_gymnast, p_event, m.season_year, m.week_number, p_score, m.meet_date,
               coalesce(nullif(btrim(m.name), ''), string_agg(n.short_name, ' / ' order by n.id = m.host_team_id, n.short_name)),
               string_agg(n.short_name, ' / ' order by n.short_name) filter (where n.id <> v_team),
               case when m.host_team_id = v_team then 'home' when m.host_team_id is not null then 'away' end,
               p_score, clock_timestamp()
          from public.ncaa_meet_teams t join public.ncaa_teams n on n.id = t.ncaa_team_id
         where t.meet_id = p_meet
        on conflict (gymnast_id, event, meet_date) where meet_date is not null
        do update set score = excluded.score, typed_score = excluded.typed_score, typed_at = excluded.typed_at,
                      source_score = case when x.typed_at is null then x.score else x.source_score end
           where x.score is distinct from excluded.score and (v_admin or (x.typed_at is not null and x.source_score is null));
    end if;

    select * into s from public.scores where gymnast_id = p_gymnast and event = p_event and meet_date = m.meet_date;
    if s.score is distinct from v_was then
        insert into public.typed_scores (user_id, meet_id, gymnast_id, event, score) values (auth.uid(), p_meet, p_gymnast, p_event, p_score);
    end if;
    return jsonb_build_object('score', s.score, 'typed', s.typed_score, 'source', s.source_score);
end $$;
revoke all on function public.admin_type_score(bigint, bigint, text, numeric) from public, anon;
grant execute on function public.admin_type_score(bigint, bigint, text, numeric) to authenticated;

/* A week's meets, how many scores each has, and whether RTN has given all of them. */
create function public.admin_score_meets(p_season int, p_week int) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_admin boolean := public.is_admin(auth.uid());
begin
    if not public.can_type_scores() then
        raise exception 'You don''t have access to type in scores' using errcode = '42501';
    end if;
    return (select coalesce(jsonb_agg(jsonb_build_object(
                'id', m.id, 'date', m.meet_date, 'time', m.meet_time, 'name', m.name, 'host', m.host_team_id,
                'open', now() >= public.score_sheet_opens_at(m.meet_date, m.meet_time) and (v_admin or not public.score_sheet_over(m.id)),
                'over', not v_admin and public.score_sheet_over(m.id),
                'opens', public.score_sheet_opens_at(m.meet_date, m.meet_time),
                'done', coalesce((select x.done from public.rtn_meet_sync x where x.meet_id = m.id), false),
                'teams', (select coalesce(jsonb_agg(t.ncaa_team_id), '[]') from public.ncaa_meet_teams t where t.meet_id = m.id),
                'scores', (select count(*) from public.scores s join public.gymnasts g on g.id = s.gymnast_id
                             join public.ncaa_meet_teams t on t.ncaa_team_id = g.ncaa_team_id and t.meet_id = m.id
                            where s.season_year = m.season_year and s.week_number = m.week_number and s.meet_date = m.meet_date)
            ) order by m.meet_date, m.id), '[]')
              from public.ncaa_meets m where m.season_year = p_season and m.week_number = p_week);
end $$;
revoke all on function public.admin_score_meets(int, int) from public, anon;
grant execute on function public.admin_score_meets(int, int) to authenticated;

/* Who has access, or with something typed, who could get it. Only the site's owner sees this and hands it out. */
create function public.owner_score_people(p_search text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_q text := lower(btrim(coalesce(p_search, '')));
begin
    if not public.am_i_site_owner() then
        raise exception 'Only the site''s owner can do that' using errcode = '42501';
    end if;
    return (select coalesce(jsonb_agg(to_jsonb(f) order by f.first, lower(f.name)), '[]') from (
        select p.id, p.display_name as name, u.username, p.role = 'scorer' as access,
               (select count(*) from public.typed_scores t where t.user_id = p.id) as typed,
               not (v_q <> '' and (starts_with(lower(p.display_name), v_q) or starts_with(lower(u.username), v_q))) as first
          from public.profiles p
          join lateral (select split_part(coalesce(a.raw_user_meta_data->>'name', ''), '#', 1) as username from auth.users a where a.id = p.id) u on true
         where case when v_q = '' then p.role = 'scorer'
                    else p.role in ('player', 'scorer') and (strpos(lower(p.display_name), v_q) > 0 or strpos(lower(u.username), v_q) > 0)
                         -- Teams from spreadsheets have accounts nobody logs in to.
                         and exists (select 1 from auth.identities i where i.user_id = p.id and i.provider = 'discord') end
         order by first, lower(p.display_name) limit case when v_q = '' then 200 else 8 end) f);
end $$;

create function public.owner_set_score_access(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if not public.am_i_site_owner() then
        raise exception 'Only the site''s owner can do that' using errcode = '42501';
    end if;
    update public.profiles set role = case when p_on then 'scorer' else 'player' end
     where id = p_user and role in ('player', 'scorer') and p_on is not null;
    if not found then
        raise exception 'That person isn''t a player here' using errcode = 'check_violation';
    end if;
end $$;
revoke all on function public.owner_score_people(text), public.owner_set_score_access(uuid, boolean) from public, anon;
grant execute on function public.owner_score_people(text), public.owner_set_score_access(uuid, boolean) to authenticated;

select pg_temp.edit('public.admin_save_meet(jsonb)', '(id, season_year, meet_date,', '(week_number, season_year, meet_date,');
select pg_temp.edit('public.admin_save_meet(jsonb)', 'host_team_id, external_id)', 'host_team_id)');
select pg_temp.edit('public.admin_save_meet(jsonb)', '((select coalesce(max(id), 0) + 1 from public.ncaa_meets),', '(public.week_number_for_meet_date((p_meet->>''meet_date'')::date),');
select pg_temp.edit('public.admin_save_meet(jsonb)', '''host_team_id'', '''')::bigint, ''admin'')', '''host_team_id'', '''')::bigint)');
select pg_temp.edit('public.admin_save_meet(jsonb)', 'set meet_date = (p_meet->>''meet_date'')::date,', 'set meet_date = (p_meet->>''meet_date'')::date,
            week_number = public.week_number_for_meet_date((p_meet->>''meet_date'')::date),');
select pg_temp.edit('public.admin_save_meet(jsonb)', '    else
        update public.ncaa_meets', '    else
        if exists (select 1 from public.ncaa_meets m join public.ncaa_meet_teams t on t.meet_id = m.id
                     join public.gymnasts g on g.ncaa_team_id = t.ncaa_team_id
                     join public.scores s on s.gymnast_id = g.id and s.meet_date = m.meet_date
                    where m.id = v_id and m.meet_date <> (p_meet->>''meet_date'')::date) then
            raise exception ''This meet has scores, so its date can''''t change'' using errcode = ''check_violation'';
        end if;
        update public.ncaa_meets');

-- RTN's score is remembered next to a typed one, also when they agree. The loader isn't in this repo, so the tests run without it.
do $$ begin
    if to_regprocedure('public.apply_rtn_meet_results(bigint, jsonb)') is not null then
        perform pg_temp.edit('public.apply_rtn_meet_results(bigint, jsonb)', 'do update set score = excluded.score, import_batch_id',
            'do update set score = excluded.score, source_score = case when scores.typed_at is not null then excluded.score end, import_batch_id');
        perform pg_temp.edit('public.apply_rtn_meet_results(bigint, jsonb)', 'where scores.score is distinct from excluded.score',
            'where scores.score is distinct from excluded.score or (scores.typed_at is not null and scores.source_score is distinct from excluded.score)');
    end if;
end $$;
commit;
