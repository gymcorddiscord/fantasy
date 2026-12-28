-- Someone can play a league by themselves: a live draft starts with one team. Autodrafts already could.
--   * Solo leagues only. Versus and Duel still need two teams.
--   * Alone, every turn is yours, so two missed turns would hand the rest of the draft to autopick. It pauses instead.
-- Works before or after slow drafts (20270321), which move the start into live_draft_begin().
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

select pg_temp.edit(coalesce(to_regprocedure('public.live_draft_begin(bigint)'), 'public.live_draft_start(bigint)'::regprocedure),
$a$coalesce(cardinality(v_teams), 0) < 2 then
        raise exception 'You need at least two teams to draft'$a$,
$b$coalesce(cardinality(v_teams), 0) < (case when (select format from public.leagues where id = p_league) = 'solo' then 1 else 2 end) then
        raise exception 'There aren''t enough teams to draft yet'$b$);

select pg_temp.edit('public.live_draft_autopick(bigint)',
$a$    -- Nobody is here and this player didn't choose autopick:$a$,
$b$    -- Drafting alone, a second missed turn pauses the draft. Nobody else is waiting.
    if cardinality(d.team_ids) = 1 and not v_on
       and exists (select 1 from public.live_draft_seats where league_member_id = v_team and missed >= 1) then
        update public.live_drafts
           set paused_ms = d.seconds * 1000, turn_ends_at = null, auto_at = null, auto_paused = true
         where league_id = p_league;
        return;
    end if;
    -- Nobody is here and this player didn't choose autopick:$b$);
commit;
