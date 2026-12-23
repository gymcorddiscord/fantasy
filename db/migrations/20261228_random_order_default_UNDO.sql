-- Live drafts go back to join order, or the order the host set. Put the older site back first.
begin;
create or replace function pg_temp.order_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.order_edit('public.use_random_draft_order(bigint)', 'draft_style in (''autodraft'', ''live'') and autodraft_completed_at is null
       and not exists (select 1 from public.live_drafts d where d.league_id = p_league and d.phase <> ''lobby'');',
    'draft_style = ''autodraft'' and autodraft_completed_at is null;');
select pg_temp.order_edit('public.use_random_draft_order(bigint)', 'Only a draft that hasn''''t started yet', 'Only an autodraft that hasn''''t run yet');
select pg_temp.order_edit('public.live_draft_start(bigint)', $old$    if (select random_draft_order from public.leagues where id = p_league) then
        update public.league_members m set draft_position = x.n
          from (select id, row_number() over (order by random()) as n
                  from public.league_members where league_id = p_league and is_playing) x
         where m.id = x.id;
    end if;
$old$, '');
select pg_temp.order_edit('public.live_draft_view(bigint, integer, integer)', '
        ''random'', l.random_draft_order,', '');
-- Live leagues that haven't drafted would otherwise keep a setting nothing reads.
update public.leagues set random_draft_order = false where draft_style = 'live' and random_draft_order and autodraft_completed_at is null;
commit;
