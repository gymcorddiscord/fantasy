-- v0.3.354: the bot can post a live draft's picks in the league's private channel, one message per round. It mentions nobody.
-- leagues.post_picks is off for every league until its host turns it on. Slow drafts already post every pick and aren't touched.
--
--   * A job asks live_draft_rounds_due() every minute (20270512_draft_round_posts_schedule.sql) and calls the bot only when a round has finished.
--     Nothing here runs when someone picks, so a slow or failed post can't hold up a draft.
--   * live_drafts.told_n is how many picks have been posted. Slow drafts use the same column, and a draft is only ever one of the two.
--   * When the host takes back a pick from a round that was already posted, that round is posted again once it's full.
--
-- Nothing changes for running drafts, but don't run it while an ordinary live draft is going. Order: this, the bot, the sites, the schedule.
-- Undo: 20270512_draft_round_posts_UNDO.sql.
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

alter table public.leagues add column post_picks boolean default false;   -- it can be null, so league copies from before this still restore
grant select (post_picks) on public.leagues to anon, authenticated;
grant insert (post_picks) on public.leagues to authenticated;   -- changing it goes through update_league_settings()
alter table public.live_drafts add column told_at timestamptz;

select pg_temp.edit('public.update_league_settings(bigint, jsonb)', $a$        hard_mode = coalesce((p_patch->>'hard_mode')::boolean, hard_mode),$a$,
    $b$        hard_mode = coalesce((p_patch->>'hard_mode')::boolean, hard_mode),
        post_picks = coalesce((p_patch->>'post_picks')::boolean, post_picks),$b$);
select pg_temp.edit('public.log_league_rules()', $a$'hard_mode',$a$, $b$'hard_mode', 'post_picks',$b$);
select pg_temp.edit('public.live_draft_cancel(bigint, integer)', $a$told_n = null, told_undos = null,$a$, $b$told_n = null, told_undos = null, told_at = null,$b$);

-- The first round that was posted and has a new pick in it since, counting from 0. Null when nothing changed, which is nearly always.
create function public.live_draft_round_changed(d public.live_drafts)
returns int language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when d.undos is distinct from d.told_undos and d.told_at is not null then
        (select min(p.n) / cardinality(d.team_ids) from public.live_draft_picks p
          where p.league_id = d.league_id and p.n < d.told_n and p.picked_at > d.told_at) end
$$;

-- Leagues whose live draft has started, finished a round or ended since the bot last posted.
create function public.live_draft_rounds_due()
returns table (league_id bigint) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select d.league_id
      from public.live_drafts d
      join public.leagues l on l.id = d.league_id and l.post_picks
      join public.league_discord c on c.league_id = d.league_id and c.channel_id is not null
     where d.slow is not true and cardinality(d.team_ids) > 0
       and (d.phase = 'live' or d.phase = 'done' and d.completed_at > now() - interval '1 hour')
       and coalesce(d.tell_after, '-infinity') <= now() and public.discord_posting_on(c.test)
       and (d.told_n is null
            or d.n / cardinality(d.team_ids) * cardinality(d.team_ids) > d.told_n
            or public.live_draft_round_changed(d) < d.n / cardinality(d.team_ids))
     order by d.tell_after nulls first, d.league_id
$$;

-- What to post for one league, or null. It's marked as posted before it's sent, so nothing is posted twice.
-- tell_after keeps the next run away for 2 minutes, or until the bot says how it went. So rounds can't overtake each other.
create function public.live_draft_rounds_claim(p_league bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    d public.live_drafts;
    l public.leagues;
    v_teams int;
    v_full int;     -- rounds that are finished
    v_from int;     -- the first one to post, counting from 0
    v_new boolean;  -- the draft just started
    v_rounds jsonb;
    v_result jsonb;
begin
    -- A pick being made right now goes first. The next run posts it.
    select * into d from public.live_drafts where league_id = p_league for update skip locked;
    if d.league_id is null or not exists (select 1 from public.live_draft_rounds_due() x where x.league_id = p_league) then return null; end if;
    select * into l from public.leagues where id = p_league;
    v_teams := cardinality(d.team_ids);
    v_full := d.n / v_teams;
    -- told_at is there if Discord didn't take the first post: then it's still a new draft.
    v_new := d.told_n is null and (d.started_at > now() - interval '3 minutes' or d.told_at is not null);
    -- Turned on for the first time halfway through a draft: only the latest round, not everything before it.
    v_from := case when v_new then 0 when d.told_n is null then greatest(v_full - 1, 0)
                   else least(d.told_n / v_teams, coalesce(public.live_draft_round_changed(d), v_full)) end;

    select coalesce(jsonb_agg(jsonb_build_object(
               'round', r + 1,
               'changed', coalesce(r * v_teams < d.told_n, false),
               'theme', case when l.round_themes is not null and l.themes_own is not true then coalesce(public.round_slot(p_league, r + 1) ->> 'n', 'Anyone') end,
               'spun', coalesce(l.themes_spun, false),
               'picks', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'by', (public.slow_draft_person(p.league_member_id) ->> 'name'),
                                    'gymnast', coalesce(al.name, g.first_name || ' ' || g.last_name),
                                    -- Never for an alias: nobody may know who an alias is until the draft ends.
                                    'school', case when p.alias_id is null then (select t.short_name from public.ncaa_teams t where t.id = g.ncaa_team_id) end,
                                    'site', p.auto or p.timed_out,
                                    'wheel', public.live_draft_wheel(d, p.n),
                                    'spun', (select t.short_name from public.live_draft_spins s join public.ncaa_teams t on t.id = s.ncaa_team_id where s.league_id = p.league_id and s.n = p.n),
                                    'theme', case when l.themes_own then coalesce(x.slot ->> 'n', 'Anyone') end,
                                    -- A team's last theme isn't spun, because it's the only one left.
                                    'last_theme', coalesce(l.themes_own, false) and p.n >= v_teams * (d.rounds - 1),
                                    'fits', p.alias_id is not null or x.slot ->> 't' is null or p.gymnast_id in (select f.id from public.theme_fits(p_league, x.slot ->> 't') f)
                                 ) order by p.n), '[]')
                           from public.live_draft_picks p
                           left join public.gymnasts g on g.id = p.gymnast_id
                           left join public.league_aliases al on al.id = p.alias_id
                           cross join lateral (select public.round_slot(p_league, case when l.themes_own then d.theme_order[p.n + 1] + 1 else r + 1 end) as slot) x
                          where p.league_id = p_league and p.n >= r * v_teams and p.n < (r + 1) * v_teams
                            and (g.id is not null or al.id is not null))) order by r), '[]')
      into v_rounds from generate_series(v_from, v_full - 1) r;

    select jsonb_build_object('channel_id', c.channel_id, 'test', c.test, 'total', d.rounds, 'started', v_new and v_full < 2, 'teams', v_teams, 'done', d.phase = 'done', 'rounds', v_rounds,
                              'n', v_full * v_teams, 'told_n', d.told_n, 'told_undos', d.told_undos, 'told_at', coalesce(d.told_at, case when v_new then now() end))
      into v_result from public.league_discord c where c.league_id = p_league;
    update public.live_drafts
       set told_n = v_full * v_teams, told_undos = undos, told_at = clock_timestamp(),
           tell_after = case when v_new or d.phase = 'done' or v_rounds <> '[]' then now() + interval '2 minutes' end
     where league_id = p_league;
    return case when v_new or d.phase = 'done' or v_rounds <> '[]' then v_result end;
end $$;

-- It's all up.
create function public.live_draft_rounds_said(p_league bigint, p_n int)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts set tell_after = null where league_id = p_league and slow is not true and told_n = p_n
$$;

-- Discord didn't take it: the next run after a minute tries again. p_sent is how many picks are in the messages it did take, if any.
create function public.live_draft_rounds_not_said(p_league bigint, p_message jsonb, p_sent int default null)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
    update public.live_drafts
       set told_n = coalesce(p_sent, (p_message ->> 'told_n')::int),
           told_undos = case when p_sent is null then (p_message ->> 'told_undos')::int else told_undos end,
           told_at = case when p_sent is null then (p_message ->> 'told_at')::timestamptz else told_at end,
           tell_after = now() + interval '1 minute'
     where league_id = p_league and slow is not true and told_n = (p_message ->> 'n')::int
$$;

-- Only the bot and the job.
revoke all on function public.live_draft_round_changed(public.live_drafts), public.live_draft_rounds_due(), public.live_draft_rounds_claim(bigint), public.live_draft_rounds_said(bigint, int), public.live_draft_rounds_not_said(bigint, jsonb, int) from public, anon, authenticated;
grant execute on function public.live_draft_rounds_due(), public.live_draft_rounds_claim(bigint), public.live_draft_rounds_said(bigint, int), public.live_draft_rounds_not_said(bigint, jsonb, int) to service_role;
commit;
