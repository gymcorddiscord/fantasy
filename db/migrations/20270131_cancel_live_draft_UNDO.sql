-- Takes back 20270131_cancel_live_draft.sql. Take the site update back first. Canceled drafts leave League History.
-- The wider list of History kinds stays, so a league copy from before this can still be put back.
-- Leagues whose canceled draft has no time yet get the deadline as their time when the host saves any setting on the older site.
begin;
create or replace function pg_temp.cancel_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.cancel_edit('public.log_league_rules()', ' or coalesce(current_setting(''gymcord.live_draft'', true), '''') = ''on''', '');
select pg_temp.cancel_edit('public.live_draft_view(bigint, integer, integer)', '
        ''canceled'', case when coalesce(d.phase, ''lobby'') = ''lobby'' then
            (select jsonb_build_object(''by'', (select display_name from public.profiles where id = t.actor_id), ''by_id'', t.actor_id,
                                       ''picks'', t.changes -> 0 -> ''picks'', ''at'', floor(extract(epoch from t.created_at) * 1000), ''times'', count(*) over ())
               from public.league_transactions t where t.league_id = l.id and t.kind = ''draft_canceled''
              order by t.id desc limit 1) end,
        ''start_at'', case when coalesce(d.phase, ''lobby'') = ''lobby'' then floor(extract(epoch from l.autodraft_start_at) * 1000) end,', '');
drop function public.live_draft_cancel(bigint, integer);
delete from public.league_transactions where kind = 'draft_canceled';
commit;
