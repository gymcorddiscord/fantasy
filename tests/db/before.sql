-- What Supabase provides before our own tables exist.
do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon; create role authenticated; create role service_role bypassrls;
        create role authenticator login noinherit;
        grant anon, authenticated, service_role to authenticator;
    end if;
end $$;
create schema auth;
create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, provider_id text);
create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Scheduled jobs are recorded, never run: tests call the job's function themselves.
create schema cron;
create table cron.job (jobid bigint generated always as identity, jobname text primary key, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
    insert into cron.job (jobname, schedule, command) values (n, s, c)
    on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n returning true $$;
create function cron.unschedule(n bigint) returns boolean language sql as $$ delete from cron.job where jobid = n returning true $$;
