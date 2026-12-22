-- Applied live Dec 22 2026. Test dates apply only to requests from the test site (header x-gymcord-site: test).
create or replace function public.app_now()
 returns timestamp with time zone
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
    select now() + case
        when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gymcord-site', '') = 'test'
        then coalesce((select t.offset_interval from public.qa_time_travel t
                       where t.user_id = auth.uid() and public.can_time_travel(t.user_id)), interval '0')
        else interval '0'
    end
$function$;
