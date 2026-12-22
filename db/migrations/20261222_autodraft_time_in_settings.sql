-- Applied live Dec 22 2026. League hosts can change the autodraft date/time in league settings
-- (autodraft leagues only, until the draft has run). It must be in the future and no later than
-- noon Eastern the day before the first Friday lock (Jan 7, 2027 at 12:00 PM ET for 2027).
create or replace function public.update_league_settings(p_league bigint, p_patch jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
    v_league public.leagues;
    v_season int := public.current_season();
    v_next_week int;
    v_max_roster int;
    v_new_up int; v_new_count int; v_new_size int;
    v_draft_at timestamptz;
    v_deadline timestamptz;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the league host can change league settings' using errcode = '42501';
    end if;
    select * into v_league from public.leagues where id = p_league for update;

    if p_patch ? 'autodraft_start_at' then
        if v_league.draft_style <> 'autodraft' then
            raise exception 'This league doesn''t use an autodraft' using errcode = 'check_violation';
        end if;
        if v_league.autodraft_completed_at is not null then
            raise exception 'The draft has already run' using errcode = 'check_violation';
        end if;
        v_draft_at := (p_patch->>'autodraft_start_at')::timestamptz;
        v_deadline := ((public.season_first_friday(v_season) - 1) + time '12:00') at time zone 'America/New_York';
        if v_draft_at is null or v_draft_at <= public.app_now() then
            raise exception 'Pick a draft time in the future' using errcode = 'check_violation';
        end if;
        if v_draft_at > v_deadline then
            raise exception 'The autodraft has to run by noon Eastern on %', to_char(v_deadline at time zone 'America/New_York', 'Mon FMDD') using errcode = 'check_violation';
        end if;
    end if;

    v_new_size := coalesce((p_patch->>'roster_size')::int, v_league.roster_size);
    v_new_up := coalesce((p_patch->>'up_count')::int, v_league.up_count);
    v_new_count := coalesce((p_patch->>'count_score')::int, v_league.count_score);
    select coalesce(max(cnt), 0) into v_max_roster from (
        select count(*) cnt from public.roster_gymnasts where league_id = p_league group by league_member_id) t;
    if v_new_size < v_max_roster then
        raise exception 'Roster size can''t go below % because a team already has % gymnasts', v_max_roster, v_max_roster using errcode = 'check_violation';
    end if;
    if v_new_size < 5 or v_new_size > 50 then raise exception 'Roster size must be 5 to 50' using errcode = 'check_violation'; end if;
    if v_new_up < 1 or v_new_up > v_new_size then raise exception 'UP must be between 1 and the roster size' using errcode = 'check_violation'; end if;
    if v_new_count < 1 or v_new_count > v_new_up then raise exception 'COUNT must be between 1 and UP' using errcode = 'check_violation'; end if;
    if p_patch ? 'name' and coalesce(length(trim(p_patch->>'name')), 0) < 2 then
        raise exception 'League name is too short' using errcode = 'check_violation';
    end if;

    if (v_new_up <> v_league.up_count or v_new_count <> v_league.count_score) and public.rosters_locked() then
        v_next_week := public.current_lineup_week(v_season);
        if not exists (select 1 from public.league_scoring_periods where league_id = p_league and season_year = v_season) then
            insert into public.league_scoring_periods (league_id, season_year, from_week, up_count, count_score)
            values (p_league, v_season, 1, v_league.up_count, v_league.count_score);
        end if;
        insert into public.league_scoring_periods (league_id, season_year, from_week, up_count, count_score)
        values (p_league, v_season, v_next_week, v_new_up, v_new_count)
        on conflict (league_id, season_year, from_week) do update set up_count = excluded.up_count, count_score = excluded.count_score;
        if v_new_up < v_league.up_count then
            delete from public.lineup_selections ls using (
                select id, row_number() over (partition by league_member_id, season_year, week_number, event order by created_at, id) rn
                  from public.lineup_selections
                 where league_id = p_league and season_year = v_season and week_number >= v_next_week) x
             where ls.id = x.id and x.rn > v_new_up;
        end if;
    elsif v_new_up < v_league.up_count then
        delete from public.lineup_selections ls using (
            select id, row_number() over (partition by league_member_id, season_year, week_number, event order by created_at, id) rn
              from public.lineup_selections where league_id = p_league and season_year = v_season) x
         where ls.id = x.id and x.rn > v_new_up;
    end if;

    update public.leagues set
        name = coalesce(nullif(trim(p_patch->>'name'), ''), name),
        league_icon = coalesce(p_patch->>'league_icon', league_icon),
        roster_size = v_new_size,
        up_count = v_new_up,
        count_score = v_new_count,
        trade_mode = coalesce(p_patch->>'trade_mode', trade_mode),
        waiver_process_day = coalesce(p_patch->>'waiver_process_day', waiver_process_day),
        waiver_priority = coalesce(p_patch->>'waiver_priority', waiver_priority),
        late_roster_adds = coalesce((p_patch->>'late_roster_adds')::boolean, late_roster_adds),
        manual_injury_trades = coalesce((p_patch->>'manual_injury_trades')::boolean, manual_injury_trades),
        theme_text = case when p_patch ? 'theme_text' then nullif(trim(p_patch->>'theme_text'), '') else theme_text end,
        other_trade_rules = case when p_patch ? 'other_trade_rules' then nullif(trim(p_patch->>'other_trade_rules'), '') else other_trade_rules end,
        autodraft_start_at = coalesce(v_draft_at, autodraft_start_at),
        settings_updated_at = now()
     where id = p_league;

    if coalesce(p_patch->>'trade_mode', v_league.trade_mode) <> 'waiver' then
        perform set_config('gymcord.privileged', 'on', true);
        update public.waiver_claims set status = 'cancelled', result_note = 'League turned off the waiver wire'
         where league_id = p_league and status = 'pending';
        perform set_config('gymcord.privileged', '', true);
    end if;
end $function$;
