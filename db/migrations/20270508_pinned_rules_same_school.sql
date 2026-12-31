-- Run after the bot is updated (v0.3.325). The pinned rules of leagues with a school wheel still say that teams spin for a school,
-- so those are due once more. The bot writes them again by itself and pings nobody.
update public.league_discord d set rules_text = null
  from public.leagues l
 where l.id = d.league_id and d.channel_id is not null and d.rules_text is not null and l.trade_mode <> 'none'
   and case when l.draft_style = 'previously_drafted' then l.trade_wheel else l.draft_wheel end = 'school';
