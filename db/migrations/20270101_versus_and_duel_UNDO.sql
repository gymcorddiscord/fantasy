-- Takes Versus and Duel out again. Put the older site back first. Run this before 20261229_one_per_school_UNDO.sql.
-- Every league goes back to Solo, and who was with whom is lost. Teams, gymnasts and scores don't change.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live' and paused_ms is null) then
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

select pg_temp.edit('public.run_autodraft_internal(bigint)', $old$
    if public.draft_waits_for(p_league) is not null then
        raise exception '%', public.draft_waits_for(p_league) using errcode = 'check_violation';
    end if;
    perform public.settle_groups(p_league);$old$, '');
select pg_temp.edit('public.live_draft_start(bigint)', $old$
    if public.draft_waits_for(p_league) is not null then
        raise exception '%', public.draft_waits_for(p_league) using errcode = 'check_violation';
    end if;
    perform public.settle_groups(p_league);$old$, '');
select pg_temp.edit('public.process_due_autodrafts()', ' and public.draft_waits_for(id) is null loop', ' loop');
select pg_temp.edit('public.process_due_autodrafts()', $old$    if public.rosters_locked() then
        for l in select g.id from public.leagues g where g.format <> 'solo'
                   and (select count(*) from public.playing_teams(g.id) where group_no is null) >= case when g.format = 'duel' then 2 else 1 end loop
            perform public.settle_groups(l.id);
        end loop;
    end if;
$old$, '');
select pg_temp.edit('public.log_league_rules()', ', ''format'', ''side_names'', ''placed_by''', '');
select pg_temp.edit('league_backups.tables()', ',
           (18, ''partner_links'', ''league_member_id in (select id from public.league_members where league_id = $1)'')', '');
select pg_temp.edit('league_backups.restore(bigint, timestamp with time zone)', ', ''partner_links''', '');

create or replace function public.league_team_limit(l public.leagues)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
    select case when l.pool_limit is null then coalesce(l.max_teams, 50)
                else least(coalesce(l.max_teams, 50), public.pool_teams(l.pool_limit, l.roster_size)) end
$function$;

create or replace function public.league_by_code(p_code text) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select to_jsonb(l) - 'join_code' from public.leagues l where l.join_code = upper(btrim(p_code));
$$;

drop function public.join_league(text, text, text, text, int, bigint);
create or replace function public.join_league(p_code text, p_team_name text, p_color_1 text, p_color_2 text)
returns public.league_members
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_league bigint;
    v_row public.league_members;
begin
    if auth.uid() is null then
        raise exception 'Log in to join a league' using errcode = 'insufficient_privilege';
    end if;
    select id into v_league from public.leagues where join_code = upper(btrim(p_code));
    if v_league is null then
        raise exception 'No league has that code' using errcode = 'check_violation';
    end if;
    insert into public.league_members (league_id, user_id, team_name, team_color_1, team_color_2)
    values (v_league, auth.uid(), p_team_name, p_color_1, p_color_2)
    returning * into v_row;
    return v_row;
end $$;
revoke execute on function public.join_league(text, text, text, text) from public, anon, authenticated;
grant execute on function public.join_league(text, text, text, text) to authenticated;

drop trigger leagues_format on public.leagues;
drop trigger ad_member_group on public.league_members;
drop trigger zz_free_partner on public.league_members;
drop function public.group_top_gymnasts(bigint, int, int), public.set_league_format(bigint, text, text[], text, jsonb), public.use_partner_link(text), public.my_partner_link(bigint),
    public.leave_partner(bigint), public.answer_partner(bigint, bigint, boolean), public.ask_partner(bigint, bigint), public.pick_side(bigint, int),
    public.my_choosing_team(bigint, text), public.settle_groups(bigint), public.pair_up(bigint, bigint), public.free_partner(),
    public.guard_member_group(), public.guard_league_format(), public.draft_waits_for(bigint), public.uneven_groups(bigint), public.playing_teams(bigint),
    public.league_drafted(public.leagues);
drop table public.partner_links;
alter table public.league_members drop column group_no, drop column partner_ask;
alter table public.leagues drop column format, drop column side_names, drop column placed_by;
-- History lines about sides and partners. The older site has no words for them.
delete from public.league_transactions where kind = 'rules' and changes is not null
    and not exists (select 1 from jsonb_array_elements(changes) c where c ->> 'what' not in ('format', 'side_names', 'placed_by', 'sides', 'partners'));
commit;
