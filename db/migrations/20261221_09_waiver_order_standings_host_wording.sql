-- Waiver priority follows the standings (lowest season total picks first),
-- as the rules page says. Ties fall back to reverse draft position.
create or replace function public.waiver_base_order(p_league bigint)
returns bigint[] language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(array_agg(m.id order by coalesce(t.total, 0) asc,
                                          coalesce(m.draft_position, 100000) desc, m.id desc), '{}')
      from public.league_members m
      left join (select league_member_id, sum(total) as total from public.team_week_scores
                  where league_id = p_league and season_year = public.current_season()
                  group by league_member_id) t on t.league_member_id = m.id
     where m.league_id = p_league
$$;

-- Accept 'wed', 'wed_2359' and 'wednesday' alike.
create or replace function public.waiver_slot(p_day text, p_at timestamptz, p_next boolean)
returns timestamptz language plpgsql stable set search_path = public, pg_temp as $$
declare
    v_dow int := case left(lower(coalesce(p_day, 'wed')), 3)
        when 'mon' then 0 when 'tue' then 1 when 'wed' then 2 when 'thu' then 3
        when 'fri' then 4 when 'sat' then 5 when 'sun' then 6 else 2 end;
    v_local timestamp := p_at at time zone 'America/New_York';
    v_slot timestamptz := ((date_trunc('week', v_local) + v_dow * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York';
begin
    if p_next then
        if v_slot <= p_at then v_slot := ((date_trunc('week', v_local) + (v_dow + 7) * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York'; end if;
    else
        if v_slot > p_at then v_slot := ((date_trunc('week', v_local) + (v_dow - 7) * interval '1 day' + time '23:59')::timestamp) at time zone 'America/New_York'; end if;
    end if;
    return v_slot;
end $$;

update public.leagues set waiver_process_day = left(waiver_process_day, 3) || '_2359'
 where waiver_process_day is not null and waiver_process_day !~ '^[a-z]{3}_2359$';

-- Server error text says "league host", like the rest of the app.
do $$
declare f record; d text;
begin
    for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in
              ('enforce_roster_rules','commissioner_roster_move','process_waivers_now','set_draft_order',
               'run_autodraft_now','request_trade','review_trade_request','update_league_settings') loop
        d := pg_get_functiondef(f.oid);
        d := replace(d, 'Only the commissioner can', 'Only the league host can');
        d := replace(d, 'your commissioner', 'your league host');
        execute d;
    end loop;
end $$;
