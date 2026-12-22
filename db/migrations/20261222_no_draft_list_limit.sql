-- Draft lists have no length limit (Christa, Dec 22 2026). Drops the 500 check from save_draft_list; the rest is unchanged.
CREATE OR REPLACE FUNCTION public.save_draft_list(p_member bigint, p_gymnast_ids bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
    if not exists (select 1 from public.league_members where id = p_member and user_id = auth.uid()) then
        raise exception 'That isn''t your team' using errcode = '42501';
    end if;
    perform 1 from public.league_members where id = p_member for no key update;
    delete from public.draft_list_entries where league_member_id = p_member;
    insert into public.draft_list_entries (league_member_id, gymnast_id, rank)
    select p_member, x.id, min(x.i) from unnest(p_gymnast_ids) with ordinality x(id, i) join public.gymnasts g on g.id = x.id group by x.id;
end $function$;
