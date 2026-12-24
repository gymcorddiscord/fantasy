begin;
set local lock_timeout = '3s';
do $$
declare t text;
begin
    foreach t in array array['leagues', 'league_members', 'roster_gymnasts', 'league_scoring_periods', 'league_transactions', 'league_transaction_items', 'waiver_runs', 'lineup_selections'] loop
        execute format('drop policy "Only signed-in members can read" on public.%I', t);
    end loop;
end $$;
create or replace view public.public_profiles as select id, display_name from public.profiles;
do $$
declare v text := pg_get_viewdef('public.team_week_event_results'::regclass); n text;
begin
    n := regexp_replace(v, '\) r\s+WHERE .*may_read_leagues.*$', ') r');
    if n = v then raise exception 'team_week_event_results has changed. Check it, then update this file.'; end if;
    execute 'create or replace view public.team_week_event_results as ' || n;
end $$;
create or replace function pg_temp.edit(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
    if length(v) - length(replace(v, p_from, '')) <> length(p_from) then raise exception '% has changed. Check it, then update this file.', p_fn; end if;
    execute replace(v, p_from, p_to);
end $$;
select pg_temp.edit('public.live_draft_sync(bigint, integer, integer, boolean)', $a$
    if not public.may_read_leagues() then raise exception 'Gymcord Fantasy is only for members of the Gymcord Discord' using errcode = '42501'; end if;$a$, '');
select pg_temp.edit('public.waiver_base_order(bigint)', ' and (auth.uid() is null or (select public.may_read_leagues()))', '');
grant execute on function public.waiver_base_order(bigint) to public, anon;
grant select on public.public_profiles, public.team_week_scores, public.team_week_event_results to anon;
drop function public.may_read_leagues();
do $$
declare
    f regprocedure := 'public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)';
    v text := pg_get_functiondef(f);
    a text := '    if v_row.channel_id is null and v_row.post_message_id is null then perform public.claim_league_channel(p_league, p_user); end if;' || chr(10);
begin
    if length(v) - length(replace(v, a, '')) <> length(a) then raise exception '% has changed. Check it, then update this file.', f; end if;
    execute replace(v, a, '');
end $$;
drop function public.claim_league_channel(bigint, uuid);
-- league_discord_channels stays: 20270121_league_details.sql uses it too, and an unused copy does no harm.
notify pgrst, 'reload schema';
commit;
