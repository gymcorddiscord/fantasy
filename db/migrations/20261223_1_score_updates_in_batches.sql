-- Road to Nationals score loader: work in short runs, so the database's 2 minute limit never throws a run away.
--  * A run stops starting new meets after 80 seconds and saves what it has. The next run carries on.
--    (Worst case is 80 s + the 2 s gap + one 20 s reply that hangs, still under 120 s.)
--  * Meets that were checked longest ago go first, so one slow meet can't hold up the rest.
--  * Sunday corrections repeat every 5 minutes for up to 2 hours. A meet checked in the last 3 hours is skipped,
--    so each meet is read once per Sunday session and the later runs find nothing left to do.
--  * They skip :00 and :30, when the nightly job runs. Only one run works at a time.
create or replace function public.rtn_sync_tick(p_mode text default 'nightly'::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
    s         public.rtn_sync_settings%rowtype;
    v_today   date := (now() at time zone 'America/New_York')::date;
    v_started timestamptz := clock_timestamp();
    r         record;
    v_out     jsonb := '[]'::jsonb;
    v_first   boolean := true;
begin
    select * into s from public.rtn_sync_settings where id = 1;
    if not coalesce(s.enabled, false) then
        return jsonb_build_object('skipped', 'disabled');
    end if;
    if not pg_try_advisory_xact_lock(hashtext('rtn_sync_tick')) then
        return jsonb_build_object('skipped', 'already running');
    end if;

    for r in
        select m.id
        from public.ncaa_meets m
        left join public.rtn_meet_sync x on x.meet_id = m.id
        where m.external_id like 'rtn:%'
          and m.meet_date <= v_today
          and (
               (p_mode = 'nightly'
                and m.meet_date >= v_today - 2
                and public.rtn_meet_due_at(m.meet_date, m.meet_time) <= now()
                and not coalesce(x.done, false)
                and coalesce(x.attempts, 0) < 8
                and (x.last_checked_at is null or x.last_checked_at < now() - interval '25 minutes'))
            or (p_mode = 'corrections'
                and m.meet_date >= v_today - 9
                and (x.last_checked_at is null or x.last_checked_at < now() - interval '3 hours'))
          )
        order by x.last_checked_at nulls first, m.meet_date, m.id
        limit 60
    loop
        if not v_first then
            exit when clock_timestamp() > v_started + interval '80 seconds';
            perform pg_sleep(s.request_gap_seconds);
        end if;
        v_first := false;
        v_out := v_out || jsonb_build_array(public.rtn_fetch_meet(r.id));
    end loop;

    return jsonb_build_object('mode', p_mode, 'meets', jsonb_array_length(v_out), 'results', v_out);
end;
$function$;

select cron.schedule('gymcord-rtn-corrections-am', '5-25/5,35-55/5 15,16 * * 0', $$select public.rtn_sync_tick('corrections')$$);
select cron.schedule('gymcord-rtn-corrections-pm', '5-25/5,35-55/5 2,3 * * 1',   $$select public.rtn_sync_tick('corrections')$$);
