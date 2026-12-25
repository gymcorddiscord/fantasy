-- Undoes 20270221_five_discord_posts.sql: back to 3 leagues a day for each host.
begin;
create or replace function public.claim_league_channel(p_league bigint, p_user uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
    if exists (select 1 from public.league_discord_channels where league_id = p_league) then return; end if;
    perform pg_advisory_xact_lock(hashtext('discord_begin_channel')); -- one at a time, so requests sent together can't all pass
    delete from public.league_discord_channels where at < now() - interval '2 days';
    if (select count(*) from public.league_discord_channels where host_id = p_user and at > now() - interval '1 day')
           >= (case when public.is_admin(p_user) then 20 else 3 end) then
        raise exception 'You''ve put as many leagues on Discord as you can today. Try again tomorrow.' using errcode = 'check_violation';
    elsif (select count(*) from public.league_discord_channels where at > now() - interval '1 day' and not public.is_admin(host_id)) >= 20 then
        raise exception 'A lot of leagues went on Discord today, so the bot is taking a break. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    insert into public.league_discord_channels (league_id, host_id) values (p_league, p_user);
end $$;

do $$
declare
    f regprocedure := 'public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)';
    v text := pg_get_functiondef(f);
    b text := $b$    select at into v_oldest from public.league_discord_posts
     where host_id = p_user and at > now() - interval '1 day' order by at desc offset 4 limit 1;
    if found and v_row.post_message_id is null and not public.is_site_owner(p_user) then
        raise exception '%', public.discord_limit_text(v_oldest) using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and not public.is_site_owner(p_user) and
       (select count(*) from public.league_discord_posts where test = p_test and at > now() - interval '1 day' and not public.is_site_owner(host_id))
$b$;
    a text := $a$    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where host_id = p_user and test = p_test and at > now() - interval '1 day')
           >= (case when p_test then 20 else 3 end) then
        raise exception 'You''ve posted as many leagues as you can today. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where test = p_test and at > now() - interval '1 day')
$a$;
begin
    if length(v) - length(replace(v, b, '')) <> length(b) then raise exception '% has changed. Check it, then update this file.', f; end if;
    execute replace(replace(v, b, a), '    v_oldest timestamptz;' || chr(10), '');
end $$;

drop function public.discord_limit_text(timestamptz);
notify pgrst, 'reload schema';
commit;
