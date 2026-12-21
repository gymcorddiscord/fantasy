"""Build the 2027 meet schedule from Road to Nationals, cross-checked against
College Gym News. Writes db/2027/2027-meets.csv and db/2027/2027-meets-import.sql.

Usage: python3 scripts/build_2027_meets.py <out_dir>
Only meets on or after FIRST_COUNTED_DATE are kept (Jan 2-7 meets don't count).
"""
import csv, json, sys, urllib.request, datetime, collections

SEASON = 2027
FIRST_COUNTED_DATE = "2027-01-08"
RTN = "https://www.roadtonationals.com/api/women"
CGN = "https://634ywh23myi7z5rqtvieshct6q0qpbof.lambda-url.us-east-2.on.aws/?bucket=cgn-weekly-results&file=meets_output_%d"
HEADERS = {"Accept": "application/json, text/plain, */*", "User-Agent": "Mozilla/5.0 (gymcord-fantasy schedule import)",
           "Referer": "https://roadtonationals.com/results/schedule/women/1"}

# CGN spells some teams differently from RTN (RTN names match ncaa_teams).
CGN_TO_RTN = {"SEMO": "S.E. Missouri", "Southeast Missouri": "S.E. Missouri", "Southern Connecticut": "Southern Conn.",
              "N.C. State": "North Carolina State", "Penn": "Pennsylvania", "Centenary": "Centenary College",
              "Cortland": "Cortland State", "Ithaca": "Ithaca College", "Springfield": "Springfield College",
              "Ursinus": "Ursinus College", "Simpson": "Simpson"}

def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))

def split(s):
    return [t.strip() for t in (s or "").split(",") if t.strip()]

def fmt_time(t):
    if not t: return ""
    h, m = int(t[:2]), t[3:5]
    return f"{(h - 1) % 12 + 1}:{m} {'PM' if h >= 12 else 'AM'} ET"

def sql(v):
    return "null" if v in (None, "") else "'" + str(v).replace("'", "''") + "'"

def main(out_dir):
    meets = []
    for wk in get(f"{RTN}/yearweeks/{SEASON}"):
        for day, v in get(f"{RTN}/schedule/{wk['date']}/0").items():
            for m in v["meets"]:
                meets.append(m)
    meets = [m for m in meets if m["d"] >= FIRST_COUNTED_DATE]

    # Multi-session championships list every team on every session. Collapse
    # sessions with the same name + same team list into one meet (first session).
    merged, seen = [], {}
    for m in sorted(meets, key=lambda m: (m["d"], m["time"] or "")):
        host = (m["home_teams"] or "").strip()
        teams = ([host] if host else []) + split(m["away_teams"])
        desc = (m["meet_desc"] or "").strip()
        key = (desc, tuple(sorted(teams))) if desc and not host else None
        if key and key in seen:
            seen[key]["sessions"] += 1
            continue
        row = {"rtn_meet_id": m["meet_id"], "meet_date": m["d"], "meet_time": fmt_time(m["time"]),
               "name": desc, "host": host, "teams": teams, "sessions": 1}
        if key: seen[key] = row
        merged.append(row)
    for r in merged:
        if r["sessions"] > 1:
            r["meet_time"] = ""  # teams are split across sessions; per-team session not published here

    # Cross-check against College Gym News: same date + same team set.
    cgn = get(CGN % SEASON)["meets"]
    cgn_keys = set()
    for c in cgn:
        if c.get("exhibition") == "TRUE" or c["date"] < FIRST_COUNTED_DATE or not c["teams"]: continue
        cgn_keys.add((c["date"], tuple(sorted(CGN_TO_RTN.get(t["team"], t["team"]) for t in c["teams"]))))
    for r in merged:
        r["in_cgn"] = (r["meet_date"], tuple(sorted(r["teams"]))) in cgn_keys or r["sessions"] > 1
    rtn_keys = {(r["meet_date"], tuple(sorted(r["teams"]))) for r in merged}
    cgn_only = sorted(k for k in cgn_keys if k not in rtn_keys)

    with open(f"{out_dir}/2027-meets.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["rtn_meet_id", "meet_date", "meet_time", "name", "host", "teams", "sessions", "also_on_cgn"])
        for r in merged:
            w.writerow([r["rtn_meet_id"], r["meet_date"], r["meet_time"], r["name"], r["host"] or "(neutral)",
                        "; ".join(r["teams"]), r["sessions"], "yes" if r["in_cgn"] else "NO"])

    all_teams = sorted({t for r in merged for t in r["teams"]})
    with open(f"{out_dir}/2027-meets-import.sql", "w") as f:
        f.write(f"""-- =============================================================
-- Gymcord Fantasy - 2027 meet schedule ({len(merged)} meets, {merged[0]['meet_date']} to {merged[-1]['meet_date']})
-- Source: roadtonationals.com schedule, cross-checked with collegegymnews.com.
-- Generated {datetime.date.today()} by scripts/build_2027_meets.py. Only meets on/after {FIRST_COUNTED_DATE}.
-- Run AFTER 2027-season-setup.sql. Safe to re-run: upserts on external_id and
-- replaces each meet's team list.
-- =============================================================
begin;

create temp table _meet_src (external_id text, meet_date date, meet_time text, name text, host text, teams text[]) on commit drop;
insert into _meet_src values
""")
        f.write(",\n".join(
            f"    ({sql('rtn:%s' % r['rtn_meet_id'])}, {sql(r['meet_date'])}, {sql(r['meet_time'])}, {sql(r['name'])}, {sql(r['host'])}, "
            f"array[{', '.join(sql(t) for t in r['teams'])}]::text[])" for r in merged) + ";\n")
        f.write(f"""
-- Every team must resolve to ncaa_teams (by short_name, name or slug). Stops here if not.
do $$
declare missing text;
begin
    select string_agg(distinct t, ', ') into missing
    from _meet_src, unnest(teams) t
    where public.resolve_ncaa_team(t) is null;
    if missing is not null then
        raise exception 'Teams not in ncaa_teams: %', missing;
    end if;
end $$;

insert into public.ncaa_meets (external_id, season_year, meet_date, meet_time, name, host_team_id, source_url)
select s.external_id, {SEASON}, s.meet_date, s.meet_time, nullif(s.name, ''), public.resolve_ncaa_team(nullif(s.host, '')),
       'https://roadtonationals.com/results/schedule/women'
from _meet_src s
on conflict (external_id) do update set
    meet_date = excluded.meet_date, meet_time = excluded.meet_time, name = excluded.name,
    host_team_id = excluded.host_team_id, updated_at = now();

delete from public.ncaa_meet_teams mt
using public.ncaa_meets m, _meet_src s
where mt.meet_id = m.id and m.external_id = s.external_id;

insert into public.ncaa_meet_teams (meet_id, ncaa_team_id)
select distinct m.id, public.resolve_ncaa_team(t)
from _meet_src s
join public.ncaa_meets m on m.external_id = s.external_id
cross join unnest(s.teams) t;

commit;

-- Check: meets per week
-- select week_number, count(*) from public.ncaa_meets where season_year = {SEASON} group by 1 order by 1;
""")
    print(f"meets kept: {len(merged)} (raw {len(meets)}), teams: {len(all_teams)}")
    print("not matched on CGN:", [(r['meet_date'], r['teams']) for r in merged if not r['in_cgn']])
    print("CGN only:", cgn_only)
    print("teams:", all_teams)

if __name__ == "__main__":
    main(sys.argv[1])
