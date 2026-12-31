-- v0.3.314: finds the channels whose pinned rules need writing again. Run before the bot is updated: the bot asks this function.
-- Rules are due when a channel has none yet, when they're in the words from before v0.3.314 (no "Lineups" part),
-- or when the draft has ended and they still say how to draft. Setting rules_text to null has them written again too.
-- Both phrases are in the bot's message.ts, and tests/database/pinned-rules.test.ts checks that they match.
create function public.pinned_rules_due() returns setof bigint
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
    select d.league_id from public.league_discord d join public.leagues l on l.id = d.league_id
     where d.channel_id is not null
       and (d.rules_text is null
            or strpos(d.rules_text, '🔒 Lineups') = 0
            or (l.autodraft_completed_at is not null and l.draft_style <> 'previously_drafted' and strpos(d.rules_text, 'The draft is done.') = 0))
     order by random()   -- so channels the bot can't write to never hold up the others
     limit 10
$$;
revoke execute on function public.pinned_rules_due() from public, anon, authenticated;
grant execute on function public.pinned_rules_due() to service_role;
