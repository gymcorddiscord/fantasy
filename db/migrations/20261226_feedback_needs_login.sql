-- Feedback needs a login, to keep spam out (Christa, Dec 23 2026). Run after the site is on v0.3.63:
-- older pages let logged-out visitors write a message and would then fail to send it.
begin;
drop policy if exists "Anyone can submit feedback" on public.feedback;
create policy "Logged-in people can submit feedback" on public.feedback for insert to authenticated
    with check (user_id = (select auth.uid()) and status = 'new' and length(message) <= 5000 and length(page_path) <= 500);
revoke insert on public.feedback from anon;
commit;
