-- Lets logged-out visitors send feedback again.
begin;
drop policy if exists "Logged-in people can submit feedback" on public.feedback;
create policy "Anyone can submit feedback" on public.feedback for insert
    with check ((user_id is null or user_id = auth.uid()) and status = 'new' and length(message) <= 5000 and length(page_path) <= 500);
grant insert on public.feedback to anon;
commit;
