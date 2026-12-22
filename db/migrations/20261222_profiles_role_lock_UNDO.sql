-- Puts back the access from before the fix, which also brings the security problem back.
grant insert, update, delete, truncate on public.profiles, public.public_profiles to anon, authenticated;
