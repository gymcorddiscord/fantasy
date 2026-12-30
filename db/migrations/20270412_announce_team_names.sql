-- The bot says someone joined once they've named their team, or 10 minutes after joining if they haven't (v0.3.288).

-- Who the league's channel has been told about. Null: nothing kept yet, so everyone let in so far counts as told.
alter table public.league_discord add column if not exists announced text[];

create or replace function public.discord_save(p_league bigint, p_patch jsonb, p_new_post boolean default false)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
    update public.league_discord d set
        status           = coalesce(p_patch->>'status', d.status),
        guild_id         = case when p_patch ? 'guild_id' then p_patch->>'guild_id' else d.guild_id end,
        post_channel_id  = case when p_patch ? 'post_channel_id' then p_patch->>'post_channel_id' else d.post_channel_id end,
        post_message_id  = case when p_patch ? 'post_message_id' then p_patch->>'post_message_id' else d.post_message_id end,
        channel_id       = case when p_patch ? 'channel_id' then p_patch->>'channel_id' else d.channel_id end,
        given_access     = case when p_patch ? 'given_access' then array(select jsonb_array_elements_text(p_patch->'given_access')) else d.given_access end,
        announced        = case when p_patch ? 'announced' then array(select jsonb_array_elements_text(p_patch->'announced')) else d.announced end,
        rules_message_id = case when p_patch ? 'rules_message_id' then p_patch->>'rules_message_id' else d.rules_message_id end,
        rules_text       = case when p_patch ? 'rules_text' then p_patch->>'rules_text' else d.rules_text end,
        busy_since       = case when p_patch ? 'busy' then null else d.busy_since end,
        posted_at        = case when p_new_post then now() else d.posted_at end
     where league_id = p_league;
    if p_new_post then
        insert into public.league_discord_posts (host_id, league_id, test)
        select l.commissioner_id, l.id, d.test from public.leagues l join public.league_discord d on d.league_id = l.id where l.id = p_league;
    end if;
end
$function$;

-- People the channel hasn't been told about, who have named their team or had 10 minutes to do it (team is null then).
-- A spot saved without a name is called "Jo’s team" or "New team 123" (joinAs in JoinLeague.tsx makes those).
create or replace function public.discord_new_names(p_league bigint)
 returns table (discord_id text, team text)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
    select i.provider_id, case when n.picked then m.team_name end
      from public.league_members m
      join public.league_discord d on d.league_id = m.league_id
      join auth.identities i on i.user_id = m.user_id and i.provider = 'discord'
      left join public.profiles p on p.id = m.user_id
      cross join lateral (select m.team_name !~ '^New team [0-9]{3}$'
                             and btrim(m.team_name) <> btrim(left(coalesce(nullif(p.display_name, ''), 'Player'), 21)) || '’s team' as picked) n
     where m.league_id = p_league and m.is_playing and not public.team_is_removed(m.id)
       and i.provider_id <> all (coalesce(d.announced, d.given_access))
       and (n.picked or m.joined_at <= now() - interval '10 minutes')
     order by m.joined_at, m.id
$function$;
revoke all on function public.discord_new_names(bigint) from public, anon, authenticated;
grant execute on function public.discord_new_names(bigint) to service_role;

-- What the timed job looks after: posts to take down, and now people to announce: nobody picked a name in time, or the page's own call got lost.
create or replace function public.discord_overdue()
 returns setof bigint
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
    (select d.league_id from public.league_discord d join public.leagues l on l.id = d.league_id
      where d.post_message_id is not null
        and (l.autodraft_completed_at is not null or public.discord_draft_time(l, d.draft_at) <= now())
      limit 5)
    union
    (select d.league_id from public.league_discord d
      where d.channel_id is not null and not d.given_access <@ coalesce(d.announced, d.given_access)
        and exists (select 1 from public.discord_new_names(d.league_id) n where n.discord_id = any (d.given_access))
      limit 5)
$function$;
