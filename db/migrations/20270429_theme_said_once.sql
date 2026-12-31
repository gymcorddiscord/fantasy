-- The bot says a round's theme once. When a wheel picks the themes, the first pick of a round comes with the theme and who
-- spun it. When the host set the order, the first turn of a round comes with it. Reminders and later turns leave it out.
-- An older bot reads this fine and only leaves out the spun themes, so this goes in just before the bot (v0.3.308).
-- Undo: 20270429_theme_said_once_UNDO.sql.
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

select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$'theme', case when d.phase = 'live' then$a$,
    $b$'theme', case when d.phase = 'live' and v_kind = 'turn' and
                          case when (select l.themes_spun from public.leagues l where l.id = p_league)
                               -- The first pick of the round says it, but not if the host took a pick back before the bot got to it.
                               then d.told_undos <> d.undos and d.n % cardinality(d.team_ids) > 0 and d.told_n <= d.n - d.n % cardinality(d.team_ids)
                               else d.n - d.n % cardinality(d.team_ids) > coalesce(d.told_n, -1) end then$b$);
select pg_temp.edit('public.slow_draft_next_message(bigint)', $a$'wheel', public.live_draft_wheel(d, p.n), 'spun', (select$a$,
    $b$'wheel', public.live_draft_wheel(d, p.n), 'spun_theme', case when p.n % cardinality(d.team_ids) = 0 and (select l.themes_spun and l.round_themes is not null from public.leagues l where l.id = p_league)
                                                                                         then jsonb_build_object('round', p.n / cardinality(d.team_ids) + 1, 'name', coalesce(public.round_slot(p_league, p.n / cardinality(d.team_ids) + 1) ->> 'n', 'Anyone')) end, 'spun', (select$b$);
commit;
