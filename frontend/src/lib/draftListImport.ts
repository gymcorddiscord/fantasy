import { Gymnast } from './api';
import { normalizeName, similarity } from './nameMatch';
import { parseCsv } from './scoreImport';
import { readXlsx } from './xlsx';

/** One gymnast as written in an imported Gymcord draft list. */
export interface DraftListRow {
    name: string;
    school: string;
}

export interface DraftListMatch {
    /** In list order, no repeats. */
    gymnasts: Gymnast[];
    /** Matched on a different spelling or school than the file has, so worth a glance. */
    loose: { row: DraftListRow; gymnast: Gymnast }[];
    unmatched: DraftListRow[];
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Reads a Gymcord draft list (.xlsx, or the same columns saved as .csv) into rows, best rank first. */
export async function readDraftListFile(file: File): Promise<DraftListRow[]> {
    if (file.size > MAX_FILE_BYTES) throw new Error('That file is too big to be a draft list.');
    let tables: string[][][];
    try {
        tables = /\.csv$/i.test(file.name) ? [parseCsv(await file.text())] : (await readXlsx(await file.arrayBuffer())).map((s) => s.rows);
    } catch {
        throw new Error("Couldn't read that file. Pick a Gymcord draft list saved as .xlsx or .csv.");
    }
    // The list is the first sheet with a Name column; later sheets hold stats and settings.
    for (const table of tables) {
        const rows = parseDraftListTable(table);
        if (rows && rows.length > 0) return rows;
    }
    throw new Error("Couldn't find a draft list in that file. It needs a Name column and a School column.");
}

function parseDraftListTable(table: string[][]): DraftListRow[] | null {
    const header = table.findIndex((r) => r.some((c) => heading(c) === 'name'));
    if (header < 0) return null;
    const cols = table[header].map(heading);
    const nameCol = cols.indexOf('name');
    const schoolCol = cols.findIndex((c) => c === 'school' || c === 'team');
    const rankCol = cols.indexOf('rank');
    if (schoolCol < 0) return null;

    const rows = table
        .slice(header + 1)
        .map((r) => ({ name: (r[nameCol] ?? '').trim(), school: (r[schoolCol] ?? '').trim(), rank: parseFloat(r[rankCol] ?? '') }))
        .filter((r) => r.name);
    // Someone may have re-sorted the sheet by another column, so go by Rank when every row has one.
    if (rows.every((r) => Number.isFinite(r.rank))) rows.sort((a, b) => a.rank - b.rank);
    return rows.map(({ name, school }) => ({ name, school }));
}

const heading = (c: string | undefined) => (c ?? '').trim().toLowerCase();

/** School names as Gymcord lists write them, where they differ from ours by more than "St." for "State". */
const SCHOOL_ALIASES: Record<string, string> = {
    'mich state': 'michigan state',
    liu: 'long island',
    pennsylvania: 'penn',
    'north carolina state': 'nc state'
};

function schoolKey(s: string): string {
    const key = s
        .toLowerCase()
        .replace(/['’.]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/ st$/, ' state');
    return SCHOOL_ALIASES[key] ?? key;
}

/** Names compared without accents, case, spaces or punctuation. */
const nameKey = (s: string) => normalizeName(s).replace(/[^a-z0-9]/g, '');

const TYPO_SIMILARITY = 0.85;

/** Finds each listed gymnast in the catalog, using the school to tell same-named gymnasts apart. */
export function matchDraftList(rows: DraftListRow[], catalog: Gymnast[]): DraftListMatch {
    const byName = new Map<string, Gymnast[]>();
    const bySchool = new Map<string, Gymnast[]>();
    const push = (map: Map<string, Gymnast[]>, key: string, g: Gymnast) => map.set(key, [...(map.get(key) ?? []), g]);
    for (const g of catalog) {
        push(byName, nameKey(`${g.firstName} ${g.lastName}`), g);
        for (const key of new Set([schoolKey(g.team.name), schoolKey(g.team.shortName)])) push(bySchool, key, g);
    }

    const exact = rows.map((row) => {
        const teammates = bySchool.get(schoolKey(row.school)) ?? [];
        return (byName.get(nameKey(row.name)) ?? []).find((g) => teammates.includes(g));
    });
    const taken = new Set(exact.map((g) => g?.id));

    const result: DraftListMatch = { gymnasts: [], loose: [], unmatched: [] };
    const seen = new Set<number>();
    rows.forEach((row, i) => {
        // Otherwise a nickname or typo at the same school, or a gymnast who has changed schools:
        // only when there's one candidate, and never one the list already names exactly.
        const free = (g: Gymnast) => !taken.has(g.id) && !seen.has(g.id);
        const gymnast =
            exact[i] ??
            only((bySchool.get(schoolKey(row.school)) ?? []).filter((g) => free(g) && isCloseName(row.name, g))) ??
            only((byName.get(nameKey(row.name)) ?? []).filter(free));
        if (!gymnast) {
            result.unmatched.push(row);
            return;
        }
        if (seen.has(gymnast.id)) return;
        seen.add(gymnast.id);
        result.gymnasts.push(gymnast);
        if (!exact[i]) result.loose.push({ row, gymnast });
    });
    return result;
}

const only = <T,>(items: T[]): T | undefined => (items.length === 1 ? items[0] : undefined);

/**
 * Same last name with a first name that could be a nickname (same first letter, like "Abby" / "Abigail",
 * or part of the other, like "Tori" / "Victoria"), or a near-identical full name.
 */
function isCloseName(listed: string, g: Gymnast): boolean {
    const a = nameKey(listed);
    const last = nameKey(g.lastName);
    const first = nameKey(g.firstName);
    if (last && a.endsWith(last)) {
        const listedFirst = a.slice(0, -last.length);
        if (listedFirst && first && (first[0] === listedFirst[0] || first.includes(listedFirst) || listedFirst.includes(first))) return true;
    }
    return similarity(a, first + last) >= TYPO_SIMILARITY;
}
