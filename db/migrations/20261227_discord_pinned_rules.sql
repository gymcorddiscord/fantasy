-- The bot pins each league's rules in its private channel, and changes that message when the rules change.
-- Run before deploying the discord-league function. The older function keeps working.
alter table public.league_discord
    add column if not exists rules_message_id text,
    add column if not exists rules_text text;   -- what the message says, so the bot only edits it when something changed

create or replace function public.discord_save(p_league bigint, p_patch jsonb, p_new_post boolean default false)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
    update public.league_discord d set
        status           = coalesce(p_patch->>'status', d.status),
        guild_id         = case when p_patch ? 'guild_id' then p_patch->>'guild_id' else d.guild_id end,
        post_channel_id  = case when p_patch ? 'post_channel_id' then p_patch->>'post_channel_id' else d.post_channel_id end,
        post_message_id  = case when p_patch ? 'post_message_id' then p_patch->>'post_message_id' else d.post_message_id end,
        channel_id       = case when p_patch ? 'channel_id' then p_patch->>'channel_id' else d.channel_id end,
        given_access     = case when p_patch ? 'given_access' then array(select jsonb_array_elements_text(p_patch->'given_access')) else d.given_access end,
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
