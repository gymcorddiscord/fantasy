-- Logged-in people could edit every column of their own profile, including the one that says who is
-- a site admin. The public_profiles view also passed edits and deletes through to everyone's profiles,
-- even without a login. The site only ever reads both, so browsers keep reading and lose the rest.
-- New sign-ups aren't affected: handle_new_user() runs as the table's owner.
-- Undo: 20261222_profiles_role_lock_UNDO.sql
revoke insert, update, delete, truncate on public.profiles, public.public_profiles from anon, authenticated;
