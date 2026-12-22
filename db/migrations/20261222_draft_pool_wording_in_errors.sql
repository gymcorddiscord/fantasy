-- Applied live Dec 22 2026: error messages say "draft pool" instead of "free agent" (Christa's wording).
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname in ('trade_request_problem','request_trade','review_trade_request','commissioner_roster_move') loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, ' is no longer a free agent', ' is no longer in the draft pool');
    d := replace(d, 'Pick at least one free agent to add', 'Pick at least one gymnast from the draft pool');
    d := replace(d, 'A requested free agent joined another team', 'A gymnast you asked for joined another team');
    d := replace(d, 'between a team and the free agent pool', 'between a team and the draft pool');
    execute d;
  end loop;
end $$;
