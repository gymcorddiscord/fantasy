-- Home state or country, major and whether she has competed elite, for the pop-up about a gymnast.
-- Members collected these, so only signed-in members can read them. They're filled in apart from this file.
begin;
set local lock_timeout = '3s';

-- The same as in 20270125_players_only_reads.sql, for a copy of the database that doesn't have it yet.
create or replace function public.may_read_leagues()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
    select auth.uid() is not null and not (public.membership_mode() = 'on' and public.is_outsider(auth.uid()))
$$;
revoke all on function public.may_read_leagues() from public;
grant execute on function public.may_read_leagues() to anon, authenticated, service_role;

create table public.gymnast_facts (
    gymnast_id bigint primary key references public.gymnasts (id) on delete cascade,
    home_state text,
    home_country text, -- instead of a state, for gymnasts from outside the US
    elite boolean not null default false,
    major text check (length(major) <= 100),
    check (home_state is null or home_country is null)
);
alter table public.gymnast_facts enable row level security;
revoke all on public.gymnast_facts from public, anon, authenticated;
grant select on public.gymnast_facts to anon, authenticated;
grant all on public.gymnast_facts to service_role;
create policy "Only signed-in members can read" on public.gymnast_facts for select to anon, authenticated using ((select public.may_read_leagues()));

notify pgrst, 'reload schema';
commit;
