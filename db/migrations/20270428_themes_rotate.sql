-- Leagues with a wheel for each round's theme always use the rotating order. Whoever is first in a round spins, and in a
-- snake that's only ever the first and the last team. Every way to set the order (creating a league, League settings, the
-- Draft tab) goes through this trigger. Other leagues keep all three orders. A draft that's running goes by live_drafts.turn_order, which this doesn't change.
-- Before the sites that say so (v0.3.306). Undo: 20270428_themes_rotate_UNDO.sql.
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

select pg_temp.edit('public.guard_round_themes()', $a$    if new.round_themes is null then return new; end if;
$a$, $b$    if new.round_themes is null then return new; end if;
    if new.themes_spun and new.autodraft_completed_at is null then new.draft_order := 'rotating'; end if;
$b$);

-- Leagues made before this that haven't started. The trigger does the same, but only when something is saved.
update public.leagues l set draft_order = 'rotating'
 where l.themes_spun and l.round_themes is not null and l.autodraft_completed_at is null and l.draft_order is distinct from 'rotating'
   and not exists (select 1 from public.live_drafts d where d.league_id = l.id and d.phase <> 'lobby');
commit;
