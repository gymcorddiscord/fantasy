-- The Injuries page (#/injuries), for members only: who's injured, when each injury was last reported or changed,
-- and when the list was last updated. The injuries themselves stay on gymnasts, where the rest of the site reads them.
--
--   * Saving an injury in Admin now keeps the time, so an injury added by hand gets a date too.
--   * injury_list() gives members the dates. The reports behind them stay for admins only.
--   * Someone without a note says "No details", whatever the reason, so nobody can tell a private one from one nobody wrote down.
--
-- Undo: 20270504_injury_page_UNDO.sql.
begin;
set local lock_timeout = '3s';

alter table public.gymnasts add column if not exists injury_changed_at timestamptz;

-- Added by hand before this: the day the site started counting the injury.
update public.gymnasts g set injury_changed_at = i.started_at
  from public.gymnast_injuries i
 where i.gymnast_id = g.id and i.ended_at is null and g.injury_status <> 'healthy' and g.injury_changed_at is null
   and not exists (select 1 from public.gymnast_injury_reports r where r.gymnast_id = g.id);

-- Already in the real database, where checks of the injury sources are logged.
create table if not exists public.injury_check_runs (
    id bigint generated always as identity primary key,
    ran_at timestamptz not null default now(),
    ok boolean not null,
    summary jsonb
);
alter table public.injury_check_runs enable row level security;
revoke all on public.injury_check_runs from anon;

create or replace function public.admin_set_injury(p_gymnast bigint, p_status text, p_note text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_note text := case when p_status = 'healthy' then null else nullif(trim(p_note), '') end;
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    if p_status not in ('healthy', 'short_term', 'long_term') then
        raise exception 'Unknown injury status' using errcode = 'check_violation';
    end if;
    -- Saving without a change keeps the old date.
    update public.gymnasts set injury_status = p_status, injury_note = v_note, injury_changed_at = now()
     where id = p_gymnast and (injury_status, injury_note) is distinct from (p_status, v_note);
end $$;

create or replace function public.injury_list() returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select case when public.may_read_leagues() then jsonb_build_object(
        'updated', (select (greatest(
            (select max(created_at) from public.gymnast_injury_reports),
            (select max(ran_at) from public.injury_check_runs where ok),
            (select max(injury_changed_at) from public.gymnasts)) at time zone 'America/New_York')::date),
        'dates', (select coalesce(jsonb_object_agg(g.id, greatest(
                (select max(r.reported_on) from public.gymnast_injury_reports r where r.gymnast_id = g.id and r.cleared_at is null),
                (g.injury_changed_at at time zone 'America/New_York')::date)), '{}')
            from public.gymnasts g
           where g.active and g.injury_status <> 'healthy')
    ) end
$$;
revoke all on function public.injury_list() from public, anon;
grant execute on function public.injury_list() to authenticated;
notify pgrst, 'reload schema';
commit;
