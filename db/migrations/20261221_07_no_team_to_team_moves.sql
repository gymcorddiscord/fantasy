-- Christa (Dec 21 2026): no gymnast moves between two teams, anywhere.
create or replace function public.commissioner_roster_move(p_league bigint, p_moves jsonb, p_note text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
    v_league public.leagues;
    v_tx bigint;
    m jsonb;
    v_g bigint; v_from bigint; v_to bigint;
    v_bad text;
begin
    if not public.is_commissioner(p_league) then
        raise exception 'Only the commissioner can make roster moves' using errcode = '42501';
    end if;
    if coalesce(length(trim(p_note)), 0) < 3 then
        raise exception 'Add a short note explaining the move' using errcode = 'check_violation';
    end if;
    if jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) = 0 then
        raise exception 'Pick at least one gymnast to move' using errcode = 'check_violation';
    end if;
    if exists (select 1 from jsonb_array_elements(p_moves) x
                where nullif(x->>'from_member_id', '') is not null and nullif(x->>'to_member_id', '') is not null) then
        raise exception 'Gymnasts can only move between a team and the free agent pool' using errcode = 'check_violation';
    end if;
    select * into v_league from public.leagues where id = p_league for update;
    if (select count(distinct (x->>'gymnast_id')) from jsonb_array_elements(p_moves) x) <> jsonb_array_length(p_moves) then
        raise exception 'A gymnast appears twice in this move' using errcode = 'check_violation';
    end if;

    v_tx := public.begin_roster_tx(p_league, 'commissioner', trim(p_note));

    -- Validate and remove first, then add, so swaps between full rosters work.
    for m in select * from jsonb_array_elements(p_moves) loop
        v_g := (m->>'gymnast_id')::bigint;
        v_from := nullif(m->>'from_member_id', '')::bigint;
        v_to := nullif(m->>'to_member_id', '')::bigint;
        if v_from is not distinct from v_to then
            raise exception 'Each gymnast has to move somewhere new' using errcode = 'check_violation';
        end if;
        if v_from is not null then
            if not exists (select 1 from public.roster_gymnasts where league_id = p_league and league_member_id = v_from and gymnast_id = v_g) then
                select first_name || ' ' || last_name into v_bad from public.gymnasts where id = v_g;
                raise exception '% is no longer on that team', coalesce(v_bad, 'That gymnast') using errcode = 'check_violation';
            end if;
            delete from public.roster_gymnasts where league_member_id = v_from and gymnast_id = v_g;
        elsif exists (select 1 from public.roster_gymnasts where league_id = p_league and gymnast_id = v_g) then
            select first_name || ' ' || last_name into v_bad from public.gymnasts where id = v_g;
            raise exception '% is already on a team in this league', coalesce(v_bad, 'That gymnast') using errcode = 'check_violation';
        end if;
        if v_to is not null and not exists (select 1 from public.league_members where id = v_to and league_id = p_league) then
            raise exception 'That team is not in this league' using errcode = 'check_violation';
        end if;
    end loop;
    for m in select * from jsonb_array_elements(p_moves) loop
        v_to := nullif(m->>'to_member_id', '')::bigint;
        if v_to is not null then
            insert into public.roster_gymnasts (league_id, league_member_id, gymnast_id)
            values (p_league, v_to, (m->>'gymnast_id')::bigint);
        end if;
    end loop;
    perform public.end_roster_tx();
    return v_tx;
end $$;
grant execute on function public.commissioner_roster_move(bigint, jsonb, text) to authenticated;
