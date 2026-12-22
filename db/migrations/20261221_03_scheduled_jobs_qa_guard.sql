-- Scheduled jobs + QA time-travel guard. Additive and backward compatible.

-- 1. One league failing must never stop the others. Each league runs in its
--    own sub-transaction; a failure is recorded on waiver_runs / logged.
create or replace function public.process_due_waivers()
returns int language plpgsql security definer set search_path = public as $$
declare l record; v_slot timestamptz; n int := 0;
begin
    for l in select * from public.leagues where trade_mode = 'waiver' loop
        v_slot := public.waiver_slot(l.waiver_process_day, now(), false);
        continue when v_slot < public.lineup_lock_at(public.current_season(), 1);
        continue when v_slot < now() - interval '3 days';
        continue when exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot);
        begin
            perform pg_advisory_xact_lock(hashtext('waivers'), l.id::int);
            if not exists (select 1 from public.waiver_runs where league_id = l.id and scheduled_for = v_slot) then
                perform public.run_waivers_internal(l.id, v_slot, null, null);
                n := n + 1;
            end if;
        exception when others then
            raise warning 'waivers failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $$;
revoke execute on function public.process_due_waivers() from public, anon, authenticated;

create or replace function public.process_due_autodrafts()
returns int language plpgsql security definer set search_path = public as $$
declare l record; n int := 0;
begin
    for l in select id from public.leagues where draft_style = 'autodraft' and autodraft_completed_at is null
               and autodraft_start_at is not null and autodraft_start_at <= now() loop
        begin
            perform pg_advisory_xact_lock(hashtext('autodraft'), l.id::int);
            perform public.run_autodraft_internal(l.id);
            n := n + 1;
        exception when others then
            raise warning 'autodraft failed for league %: %', l.id, sqlerrm;
        end;
    end loop;
    return n;
end $$;
revoke execute on function public.process_due_autodrafts() from public, anon, authenticated;

-- 2. Time travel only for named QA accounts and admins (an email domain is
--    not proof: anyone could register an address on it).
create table if not exists public.qa_accounts (user_id uuid primary key references auth.users (id) on delete cascade);
alter table public.qa_accounts enable row level security;
insert into public.qa_accounts (user_id)
select id from auth.users where email in ('qa-bot-1@gymcord.test', 'qa-bot-2@gymcord.test', 'qa-bot-3@gymcord.test', 'qa-bot-4@gymcord.test')
on conflict do nothing;

create or replace function public.can_time_travel(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (select 1 from public.qa_accounts where user_id = p_user) or public.is_admin(p_user)
$$;

create or replace function public.app_now()
returns timestamptz language sql stable security definer set search_path = public, pg_temp as $$
    select now() + coalesce((select t.offset_interval from public.qa_time_travel t
                              where t.user_id = auth.uid() and public.can_time_travel(t.user_id)), interval '0')
$$;

create or replace function public.set_time_travel(p_as_of timestamptz)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if not public.can_time_travel() then
        raise exception 'Time travel is only for admins and QA accounts' using errcode = '42501';
    end if;
    if p_as_of is null then
        delete from public.qa_time_travel where user_id = auth.uid();
    else
        insert into public.qa_time_travel (user_id, offset_interval) values (auth.uid(), p_as_of - now())
        on conflict (user_id) do update set offset_interval = excluded.offset_interval, updated_at = now();
    end if;
    return public.app_now();
end $$;

-- 3. Every 5 minutes: due waivers and due autodrafts.
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname in ('gymcord-waivers', 'gymcord-autodraft');
select cron.schedule('gymcord-waivers', '*/5 * * * *', $$select public.process_due_waivers()$$);
select cron.schedule('gymcord-autodraft', '*/5 * * * *', $$select public.process_due_autodrafts()$$);
