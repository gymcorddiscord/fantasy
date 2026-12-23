-- Live drafts can have the site draw the team order, like autodrafts. New leagues on the site start with this on.
-- The draw happens when the host starts the draft, so everyone who joined is in it. Existing leagues don't change.
begin;

create or replace function pg_temp.order_edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if (length(v) - length(replace(v, p_from, ''))) <> length(p_from) then
        raise exception '% has changed. Check it, then update this file.', p_fn;
    end if;
    execute replace(v, p_from, p_to);
end $$;

select pg_temp.order_edit('public.use_random_draft_order(bigint)', 'draft_style = ''autodraft'' and autodraft_completed_at is null;',
    'draft_style in (''autodraft'', ''live'') and autodraft_completed_at is null
       and not exists (select 1 from public.live_drafts d where d.league_id = p_league and d.phase <> ''lobby'');');
select pg_temp.order_edit('public.use_random_draft_order(bigint)', 'Only an autodraft that hasn''''t run yet', 'Only a draft that hasn''''t started yet');

select pg_temp.order_edit('public.live_draft_start(bigint)', '    select array_agg(id order by coalesce(draft_position, 100000), id) into v_teams', $new$    if (select random_draft_order from public.leagues where id = p_league) then
        update public.league_members m set draft_position = x.n
          from (select id, row_number() over (order by random()) as n
                  from public.league_members where league_id = p_league and is_playing) x
         where m.id = x.id;
    end if;
    select array_agg(id order by coalesce(draft_position, 100000), id) into v_teams$new$);

-- The draft room says the order is drawn at the start instead of showing one that won't be used.
select pg_temp.order_edit('public.live_draft_view(bigint, integer, integer)', '''phase'', coalesce(d.phase, ''lobby''),', '''phase'', coalesce(d.phase, ''lobby''),
        ''random'', l.random_draft_order,');
commit;
