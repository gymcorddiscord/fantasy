-- Applied live Dec 22 2026 (migration random_draft_order), approved by Christa.
-- Autodraft leagues can have the site draw the team order at random.
-- The draw happens when the draft runs, so everyone who joined by then is in it.
-- The result is saved in league_members.draft_position, the same place a host's own order goes.
alter table public.leagues add column if not exists random_draft_order boolean not null default false;

-- Host, before the autodraft runs: draw the order at random.
create or replace function public.use_random_draft_order(p_league bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can set the draft order' using errcode = '42501';
    end if;
    update public.leagues set random_draft_order = true
     where id = p_league and draft_style = 'autodraft' and autodraft_completed_at is null;
    if not found then
        raise exception 'Only an autodraft that hasn''t run yet can use a random order' using errcode = 'check_violation';
    end if;
end $$;
revoke execute on function public.use_random_draft_order(bigint) from public, anon;
grant execute on function public.use_random_draft_order(bigint) to authenticated;

-- Both edits below start from the function that is live now and stop if it isn't what we expect.
do $do$
declare s text; t text;
begin
    -- Setting an order by hand turns the random draw off, unless the draft already ran.
    s := pg_get_functiondef('public.set_draft_order(bigint, bigint[])'::regprocedure);
    if s not like '%random_draft_order%' then
        t := replace(s, $a$    for i in 1 .. array_length(p_member_ids, 1) loop$a$,
$b$    update public.leagues set random_draft_order = false
     where id = p_league and random_draft_order and autodraft_completed_at is null;
    for i in 1 .. array_length(p_member_ids, 1) loop$b$);
        if t = s then raise exception 'set_draft_order has changed; update this migration'; end if;
        execute t;
    end if;

    s := pg_get_functiondef('public.run_autodraft_internal(bigint)'::regprocedure);
    if s not like '%random_draft_order%' then
        t := replace(s, $a$    select coalesce(array_agg(id order by coalesce(draft_position, 100000), id), '{}') into v_base$a$,
$b$    if v_league.random_draft_order then
        update public.league_members m set draft_position = x.n
          from (select id, row_number() over (order by random()) as n
                  from public.league_members where league_id = p_league and is_playing) x
         where m.id = x.id;
    end if;
    select coalesce(array_agg(id order by coalesce(draft_position, 100000), id), '{}') into v_base$b$);
        if t = s then raise exception 'run_autodraft_internal has changed; update this migration'; end if;
        execute t;
    end if;
end $do$;
