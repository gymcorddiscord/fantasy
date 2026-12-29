-- A Solo league can be for one player: the limit on teams can be 1 (v0.3.268).
--   * Versus and Duel still need two: guard_league_format() refuses an odd number.
--   * A slow draft needs someone to take turns with, so those leagues stay at 2 or more.
--   * Posting on Discord still asks for 2 or more: a post looks for other players.
-- Run it before the site. Undo: 20270330_one_team_limit_UNDO.sql
begin;
set local lock_timeout = '3s'; -- gives up instead of making both sites wait. It can be run again.
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

alter table public.leagues drop constraint leagues_max_teams_check;
alter table public.leagues add constraint leagues_max_teams_check check (max_teams between 1 and 50);

select pg_temp.edit('public.set_team_limit(bigint, int)',
$a$    if p_teams is null or p_teams not between 2 and 50 then
        raise exception 'Pick between 2 and 50 teams' using errcode = 'check_violation';
    end if;$a$,
$b$    if p_teams is null or p_teams not between 1 and 50 then
        raise exception 'Pick between 1 and 50 teams' using errcode = 'check_violation';
    elsif p_teams = 1 and coalesce((to_jsonb(l) ->> 'slow_draft')::boolean, false) then
        raise exception 'A slow draft needs at least two teams' using errcode = 'check_violation';
    end if;$b$);
commit;
