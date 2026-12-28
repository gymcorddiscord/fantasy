-- Puts back the version from 20270323_slow_drafts.sql: a message after every pick.
create or replace function public.slow_draft_turns_due()
returns table (league_id bigint, kind text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select d.league_id,
           case when d.phase = 'done' then 'done' when (d.told_n, d.told_undos) is distinct from (d.n, d.undos) then 'turn' else 'reminder' end
      from public.live_drafts d join public.league_discord c on c.league_id = d.league_id and c.channel_id is not null
     where d.slow and coalesce(d.tell_after, '-infinity') <= now() and public.discord_posting_on(c.test)
       and (d.phase = 'done' and d.told_n is distinct from d.n and d.completed_at > now() - interval '1 day'
            or d.phase = 'live' and d.paused_ms is null and d.auto_at > now()
               -- The site is about to pick for a team on autopick. Whoever comes after gets the mention.
               and not coalesce((select s.autopick from public.live_draft_seats s where s.league_member_id = public.live_draft_team(d, d.n)), false)
               and ((d.told_n, d.told_undos) is distinct from (d.n, d.undos)
                    or (d.reminded_n, d.reminded_undos) is distinct from (d.n, d.undos)
                       and d.turn_ends_at - now() <= d.seconds * interval '0.5 second'))
     order by d.auto_at nulls first
$$;
