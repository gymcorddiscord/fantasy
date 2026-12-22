# 2027 season data: rosters, meets, logos

**Applied to the live Supabase project on Dec 20, 2026.** The setup ran as the migration `season_2027_setup`, which first copied the gymnast table to `gymnasts_backup_20261220`. The roster ran as the id-level diff in `applied-2026-12-20-roster-diff.sql`, which is the same result as `2027-roster-import.sql` tested on a copy of live data. The meets ran as `2027-meets-import.sql`.

Run these in the Supabase SQL Editor, in this order:

1. `2027-season-setup.sql`: schema changes (once).
   - Meets before the first Friday lock (Jan 2-7, 2027) become **Week 0**, so they don't count for fantasy. Week 1 starts Fri Jan 8.
   - New tables: `ncaa_meets` and `ncaa_meet_teams` (one row per meet), and `ncaa_team_aliases` with `resolve_ncaa_team()` to handle different spellings of team names.
   - `gymnast_meet_schedule` is now a **view** built from the meets and the active rosters. It has the same columns, so the Lineups page needs no change. The old hand-curated table is kept as `gymnast_meet_schedule_legacy`.
   - Roster import: `roster_import_staging` and `apply_roster_import(season)`.
2. `2027-roster-import.sql`: 1,909 gymnasts on 85 teams (including Uncommitted), plus logo paths. Fisk and Iowa State are defunct, so their gymnasts are marked inactive.
   - It matches returning gymnasts by team and full name, and also by former name (4 name changes). It also matches nicknames (Liza/Elizaveta) when they're unambiguous on the same team.
   - It moves transfers when the name matches exactly one gymnast on another team.
   - It adds freshmen.
   - It marks gymnasts who are no longer on an imported team's roster as inactive.
   - Team names follow the spreadsheet, which is how `ncaa_teams` spells them. Road to Nationals spellings map to them through `ncaa_team_aliases`. The import never creates teams.
3. `2027-meets-import.sql`: 357 meets from Jan 8 to Mar 20, 2027 (regular season plus conference championships).
   - It upserts on the RTN meet id, so you can re-run it after schedule changes.

All three are re-runnable. They were tested together on a local Postgres 16 copy of `schema.sql` and `seed-gymnasts.sql`.

## Sources
- Meets: roadtonationals.com schedule API, cross-checked against collegegymnews.com. Every regular-season meet matches between the two. CGN hasn't listed teams for the conference championships yet.
- Multi-session championships (Big Ten, SEC, ACC, Big 12, GEC, WAIC) are stored as one meet with no time, because neither site says which session each team is in yet.
- Rosters: community "2027 roster.xlsx" (last updated 12/19/26). Recruits still listed under Uncommitted after committing count on their team. Rhode Island College's roster is marked "*roster not out yet".
- Logos: `frontend/public/logos/*.png`. `logo_url` is stored as a relative path like `logos/utah.png`, so prefix it with `import.meta.env.BASE_URL` when you render it.

## Refreshing
Use `python3 scripts/build_2027_meets.py db/2027` or `python3 scripts/build_2027_rosters.py <roster.xlsx> frontend/public/logos db/2027`. The roster script needs openpyxl.
