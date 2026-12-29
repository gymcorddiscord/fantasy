-- Slow drafts: when someone has two picks in a row, the bot waits for both and says them in one message.
-- They already know it's their turn: the message before said "You get two picks in a row."
-- Only slow drafts use this function. Undo: 20270324_slow_draft_two_picks_UNDO.sql.
create or replace function public.slow_draft_turns_due()
returns table (league_id bigint, kind text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select x.league_id, case when x.phase = 'done' then 'done' when x.news then 'turn' else 'reminder' end
      from (select d.*, up.team,
                   (d.told_n, d.told_undos) is distinct from (d.n, d.undos)
                   -- Not after a pick the site made for them: then they need to hear that they're up again.
                   and not (coalesce(d.told_n < d.n and d.told_undos = d.undos, false)
                            and exists (select 1 from public.live_draft_picks p
                                         where p.league_id = d.league_id and p.n = d.n - 1 and not p.auto and not p.timed_out
                                           and p.league_member_id = up.team)) as news
              from public.live_drafts d, lateral (select case when d.phase = 'live' then public.live_draft_team(d, d.n) end as team) up where d.slow) x
      join public.league_discord c on c.league_id = x.league_id and c.channel_id is not null
     where coalesce(x.tell_after, '-infinity') <= now() and public.discord_posting_on(c.test)
       and (x.phase = 'done' and x.told_n is distinct from x.n and x.completed_at > now() - interval '1 day'
            or x.phase = 'live' and x.paused_ms is null and x.auto_at > now()
               -- The site is about to pick for a team on autopick. Whoever comes after gets the mention.
               and not coalesce((select s.autopick from public.live_draft_seats s where s.league_member_id = x.team), false)
               and (x.news
                    or (x.reminded_n, x.reminded_undos) is distinct from (x.n, x.undos)
                       and x.turn_ends_at - now() <= x.seconds * interval '0.5 second'))
     order by x.auto_at nulls first
$$;
