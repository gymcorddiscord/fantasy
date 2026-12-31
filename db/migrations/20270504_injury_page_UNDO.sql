-- Undo of 20270504_injury_page.sql. Put the site back first: the Injuries page needs injury_list().
-- injury_check_runs stays: the real database had it before.
begin;
set local lock_timeout = '3s';
drop function if exists public.injury_list();
create or replace function public.admin_set_injury(p_gymnast bigint, p_status text, p_note text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
    if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
    if p_status not in ('healthy', 'short_term', 'long_term') then
        raise exception 'Unknown injury status' using errcode = 'check_violation';
    end if;
    update public.gymnasts set injury_status = p_status,
        injury_note = case when p_status = 'healthy' then null else nullif(trim(p_note), '') end
     where id = p_gymnast;
end $$;
alter table public.gymnasts drop column if exists injury_changed_at;
notify pgrst, 'reload schema';
commit;
