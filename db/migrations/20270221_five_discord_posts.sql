-- v0.3.190: a host can put 5 leagues on Discord in any 24 hours, on both sites. The site's owner has no limit.
-- The message says what the limit is and how long to wait. Undo: 20270221_five_discord_posts_UNDO.sql
begin;

/** What a host reads at the limit. p_oldest is when the first of their last 5 went up. */
create function public.discord_limit_text(p_oldest timestamptz)
returns text language sql stable set search_path to 'public', 'pg_temp' as $$
    select 'You can post to Discord 5 times in any 24 hours, and you''ve reached that limit. You can post again in about '
        || case when m <= 1 then '1 minute' when m <= 90 then m || ' minutes' else ceil(m / 60.0) || ' hours' end || '.'
      from (select ceil(extract(epoch from p_oldest + interval '1 day' - now()) / 60)::int as m) x
$$;
revoke all on function public.discord_limit_text(timestamptz) from public, anon, authenticated;
grant execute on function public.discord_limit_text(timestamptz) to service_role;

create or replace function public.claim_league_channel(p_league bigint, p_user uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
    v_oldest timestamptz;
begin
    if exists (select 1 from public.league_discord_channels where league_id = p_league) then return; end if;
    perform pg_advisory_xact_lock(hashtext('discord_begin_channel')); -- one at a time, so requests sent together can't all pass
    delete from public.league_discord_channels where at < now() - interval '2 days';
    if not public.is_site_owner(p_user) then
        select at into v_oldest from public.league_discord_channels
         where host_id = p_user and at > now() - interval '1 day' order by at desc offset 4 limit 1;
        if found then
            raise exception '%', public.discord_limit_text(v_oldest) using errcode = 'check_violation';
        elsif (select count(*) from public.league_discord_channels where at > now() - interval '1 day' and not public.is_admin(host_id)) >= 20 then
            raise exception 'A lot of leagues went on Discord today, so the bot is taking a break. Try again tomorrow.' using errcode = 'check_violation';
        end if;
    end if;
    insert into public.league_discord_channels (league_id, host_id) values (p_league, p_user);
end $$;

do $$
declare
    f regprocedure := 'public.discord_begin_post(bigint,uuid,boolean,text,text,boolean,integer,timestamptz)';
    v text := pg_get_functiondef(f);
    a text := $a$    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where host_id = p_user and test = p_test and at > now() - interval '1 day')
           >= (case when p_test then 20 else 3 end) then
        raise exception 'You''ve posted as many leagues as you can today. Try again tomorrow.' using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and
       (select count(*) from public.league_discord_posts where test = p_test and at > now() - interval '1 day')
$a$;
    b text := $b$    select at into v_oldest from public.league_discord_posts
     where host_id = p_user and at > now() - interval '1 day' order by at desc offset 4 limit 1;
    if found and v_row.post_message_id is null and not public.is_site_owner(p_user) then
        raise exception '%', public.discord_limit_text(v_oldest) using errcode = 'check_violation';
    end if;
    if v_row.post_message_id is null and not public.is_site_owner(p_user) and
       (select count(*) from public.league_discord_posts where test = p_test and at > now() - interval '1 day' and not public.is_site_owner(host_id))
$b$;
    d text := '    v_on_site boolean;' || chr(10);
begin
    perform 'public.is_site_owner(uuid)'::regprocedure; -- stops here if 20270220_owner_deletes_leagues.sql isn't in
    if length(v) - length(replace(v, a, '')) <> length(a) or length(v) - length(replace(v, d, '')) <> length(d) then
        raise exception '% has changed. Check it, then update this file.', f;
    end if;
    execute replace(replace(v, a, b), d, d || '    v_oldest timestamptz;' || chr(10));
end $$;

notify pgrst, 'reload schema';
commit;
