-- Put the site back to a version before v0.3.126 first: newer ones read seen_tips to log people in.
begin;
drop function if exists public.mark_tips_seen(text[]);
alter table public.profiles drop column if exists seen_tips;
commit;
