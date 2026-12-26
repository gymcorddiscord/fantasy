-- The last season of gymnasts who sat out the one after it, for the pop-up about a gymnast.
-- It's a table of its own, so averages, NQS, draft lists and scoring potential can't pick these scores up.
-- Only signed-in members can read it. It's filled in apart from this file.
begin;
set local lock_timeout = '3s';
do $$ begin
    if exists (select 1 from public.live_drafts where phase = 'live') then raise exception 'A live draft is running'; end if;
end $$;

create table public.gymnast_earlier_seasons (
    gymnast_id bigint primary key references public.gymnasts (id) on delete cascade,
    season_year integer not null,
    school text check (length(school) <= 60), -- only if it isn't the one she's at now
    team_meets integer not null check (team_meets > 0),
    nqs jsonb not null check (jsonb_typeof(nqs) = 'object'), -- {"vault": 9.8}
    meets jsonb not null check (jsonb_typeof(meets) = 'array') -- newest first: [{"date": "2025-03-22", "meet": "vs LSU", "scores": {"vault": 9.8}}]
);
alter table public.gymnast_earlier_seasons enable row level security;
revoke all on public.gymnast_earlier_seasons from public, anon, authenticated;
grant select on public.gymnast_earlier_seasons to anon, authenticated;
grant all on public.gymnast_earlier_seasons to service_role;
create policy "Only signed-in members can read" on public.gymnast_earlier_seasons for select to anon, authenticated using ((select public.may_read_leagues()));

notify pgrst, 'reload schema';
commit;
