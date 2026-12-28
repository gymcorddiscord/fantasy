-- Undoes 20270322_draft_alone.sql. Put the older site back first. A draft that has already started keeps going.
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
$a$coalesce(cardinality(v_teams), 0) < (case when (select format from public.leagues where id = p_league) = 'solo' then 1 else 2 end) then
        raise exception 'There aren''t enough teams to draft yet'$a$,
$b$coalesce(cardinality(v_teams), 0) < 2 then
        raise exception 'You need at least two teams to draft'$b$);

select pg_temp.edit('public.live_draft_autopick(bigint)',
$a$    -- Drafting alone, a second missed turn pauses the draft. Nobody else is waiting.
    if cardinality(d.team_ids) = 1 and not v_on
       and exists (select 1 from public.live_draft_seats where league_member_id = v_team and missed >= 1) then
        update public.live_drafts
           set paused_ms = d.seconds * 1000, turn_ends_at = null, auto_at = null, auto_paused = true
         where league_id = p_league;
        return;
    end if;
$a$, '');
commit;
