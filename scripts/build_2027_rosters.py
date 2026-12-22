"""Build the 2027 roster import from the community roster spreadsheet
("2027 roster.xlsx", Gymnasts tab) and the school logo pack.

Usage: python3 scripts/build_2027_rosters.py <roster.xlsx> <logos_dir> <out_dir>
Writes <out_dir>/2027-rosters.csv and <out_dir>/2027-roster-import.sql.
Team names are kept exactly as the spreadsheet spells them: ncaa_teams was
built from the same spreadsheet. Needs openpyxl.
"""
import csv, datetime, os, re, sys, collections
import openpyxl

SEASON = 2027
TEAM_RENAME = {"ZUncommitted": "Uncommitted"}
DEFUNCT_TEAMS = ["Fisk", "Iowa State"]        # programs ended; gymnasts marked inactive
LOGO_MAP = {  # logo file stem -> ncaa_teams.short_name, where it isn't just the slug
    "n-c-state": "NC State", "texas-woman-s": "Texas Woman's", "semo": "SEMO", "southern-connecticut": "SCSU",
    "penn": "Penn", "ithaca": "Ithaca", "cortland": "Cortland", "centenary": "Centenary", "springfield": "Springfield",
    "ursinus": "Ursinus", "william-and-mary": "William & Mary", "liu": "Long Island", "simpson": "Simpson College",
}
CLASS_OK = {"FR", "SO", "JR", "SR", "5TH", "R-FR", "R-SO", "R-JR", "R-SR", "6TH"}
PARTICLES = {"van", "de", "del", "der", "la", "le", "el", "st.", "bat", "di", "da", "von", "dos", "du"}
NAME_OVERRIDES = {"Rosa Juarez Baez": ("Rosa", "Juarez Baez"), "Mireia Vargas Tomas": ("Mireia", "Vargas Tomas"),
                  "Jolyn Sicat Valeros": ("Jolyn", "Sicat Valeros"), "Luciana Valdez Tirado": ("Luciana", "Valdez Tirado")}

def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")

def clean_name(n):
    n = re.sub(r"\s*['\"‘’“”][^'\"‘’“”]+['\"‘’“”]\s*", " ", str(n))  # drop quoted nicknames
    return re.sub(r"\s+", " ", n).strip()

def split_name(full):
    if full in NAME_OVERRIDES: return NAME_OVERRIDES[full]
    t = full.split(" ")
    if len(t) == 1: return t[0], ""
    if len(t) == 2: return t[0], t[1]
    for i in range(1, len(t) - 1):
        if t[i].lower() in PARTICLES:
            return " ".join(t[:i]), " ".join(t[i:])
    return " ".join(t[:-1]), t[-1]

def sql(v):
    return "null" if v in (None, "") else "'" + str(v).replace("'", "''") + "'"

def read_rows(xlsx):
    wb = openpyxl.load_workbook(xlsx, read_only=True, data_only=True)
    rows = []
    for r in wb["Gymnasts"].iter_rows(min_row=4, values_only=True):
        team, name, yr, note = r[1], r[2], r[3], r[4]
        if not team or not name or str(name).strip().lower().startswith("fill in"): continue
        team = TEAM_RENAME.get(team, team)
        if team in DEFUNCT_TEAMS: continue
        full = clean_name(name)
        first, last = split_name(full)
        yr = str(yr).strip().upper() if yr else ""
        note = "" if note is None else str(note).strip()
        if note.endswith(".0"): note = note[:-2]
        former = note if re.fullmatch(r"[A-Z][\w'.-]+ [A-Z][\w'.-]+", note) and note.split()[0] == full.split()[0] else ""
        rows.append({"team": team, "full_name": full, "first_name": first, "last_name": last,
                     "class_year": yr if yr in CLASS_OK else "", "former_name": former, "note": "" if former else note})
    # The spreadsheet keeps some recruits under Uncommitted after they commit;
    # the team row wins.
    on_team = {r["full_name"].lower() for r in rows if r["team"] != "Uncommitted"}
    return [r for r in rows if not (r["team"] == "Uncommitted" and r["full_name"].lower() in on_team)]

def main(xlsx, logos_dir, out_dir):
    rows = read_rows(xlsx)
    teams = sorted({r["team"] for r in rows})
    with open(f"{out_dir}/2027-rosters.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)

    by_slug = {slugify(t): t for t in teams}
    logos = {}
    for fn in sorted(os.listdir(logos_dir)):
        team = LOGO_MAP.get(fn.rsplit(".", 1)[0]) or by_slug.get(fn.rsplit(".", 1)[0])
        if team: logos[team] = f"logos/{fn}"

    # Compact payload: one tab-separated line per gymnast.
    payload = "\n".join("\t".join(r[k] for k in ("team", "full_name", "first_name", "last_name", "class_year", "former_name", "note"))
                        for r in rows)
    assert "$roster$" not in payload
    with open(f"{out_dir}/2027-roster-import.sql", "w") as f:
        f.write(f"""-- =============================================================
-- Gymcord Fantasy - 2027 rosters ({len(rows)} gymnasts, {len(teams)} teams incl. Uncommitted) + logos
-- Source: community "2027 roster.xlsx" (Gymnasts tab, last updated 12/19/26).
-- Defunct programs ({', '.join(DEFUNCT_TEAMS)}) are left out and their gymnasts marked inactive.
-- Generated {datetime.date.today()} by scripts/build_2027_rosters.py.
-- Run AFTER 2027-season-setup.sql. Re-runnable.
-- =============================================================
begin;

do $$
declare missing text;
begin
    select string_agg(t, ', ' order by t) into missing
    from unnest(array[{", ".join(sql(t) for t in teams)}]::text[]) t
    where public.resolve_ncaa_team(t) is null;
    if missing is not null then
        raise exception 'Teams not found in ncaa_teams: %', missing;
    end if;
end $$;

update public.ncaa_teams t set logo_url = v.logo_url
from (values
{",\n".join(f"    ({sql(t)}, {sql(p)})" for t, p in sorted(logos.items()))}
) as v(short_name, logo_url)
where t.id = public.resolve_ncaa_team(v.short_name);

update public.gymnasts set active = false
where ncaa_team_id in (select id from public.ncaa_teams where short_name in ({", ".join(sql(t) for t in DEFUNCT_TEAMS)}));

delete from public.roster_import_staging where season_year = {SEASON};
insert into public.roster_import_staging (season_year, team, full_name, first_name, last_name, class_year, former_name, note)
select {SEASON}, c[1], c[2], c[3], c[4], nullif(c[5], ''), nullif(c[6], ''), nullif(c[7], '')
from unnest(string_to_array($roster${payload}$roster$, E'\\n')) line,
     lateral (select string_to_array(line, E'\\t') as c) x;

select * from public.apply_roster_import({SEASON});

commit;
""")
    print("rows", len(rows), "teams", len(teams), "logos", len(logos), "no logo", sorted(set(teams) - set(logos)))

if __name__ == "__main__":
    main(*sys.argv[1:4])
