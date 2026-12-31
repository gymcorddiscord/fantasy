-- Run after the site and the bot are updated (v0.3.324). The pinned rules have clearer words and links to the Trades page,
-- so every channel's rules are due once more. The bot writes them again by itself, ten channels every 5 minutes, and pings nobody.
update public.league_discord set rules_text = null where channel_id is not null and rules_text is not null;
