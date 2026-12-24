import { existsSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { MeetScores } from '../../frontend/src/lib/gymnastScores';

vi.mock('../../frontend/src/lib/supabase', () => ({ supabase: {} }));
const { summarize, teamRanks, trendWord } = await import('../../frontend/src/lib/gymnastScores');
const meets2026 = (await import('../../frontend/src/lib/meets2026.json')).default;

// Newest first, like the list.
const on = (...vault: (number | null)[]): MeetScores[] => vault.map((v, i) => ({ date: `2026-01-${20 - i}`, meet: null, scores: v == null ? {} : { vault: v } }));

it('works out the numbers from the scores, and rounds halves up like the database', () => {
    expect(summarize(on(9.75, null, 9.725, 9.9))).toEqual([{ event: 'vault', average: 9.792, median: 9.75, high: 9.9, last: 9.75, scores: [9.9, 9.725, 9.75] }]);
    // 9.7375 and 9.8125, both exactly halfway.
    expect(summarize(on(9.75, 9.725))[0]).toMatchObject({ average: 9.738, median: 9.738 });
    expect(summarize(on(9.85, 9.775))[0]).toMatchObject({ average: 9.813, median: 9.813 });
    expect(summarize(on(null))).toEqual([]);
});

it('has each school’s 2026 meets once, in order, with a name', () => {
    for (const [school, meets] of Object.entries(meets2026.meets)) {
        const dates = meets.map((m) => m[0] as string);
        expect(dates, school).toEqual([...dates].sort());
        for (const [date, kind, name] of meets) {
            expect(date).toMatch(/^2026-0[1-4]-\d\d$/);
            expect(['h', 'a', 'n']).toContain(kind);
            expect(name, `${school} ${date}`).toBeTruthy();
        }
    }
    for (const school of Object.values(meets2026.movedFrom)) {
        expect(meets2026.meets).toHaveProperty(String(school));
        expect(meets2026.names).toHaveProperty(String(school));
    }
});

it('shows a score halfway between two as the higher one', async () => {
    const { fmtScore } = await import('../../frontend/src/lib/lineups');
    expect([9.7875, 9.9125, 9.8, null].map((n) => fmtScore(n))).toEqual(['9.788', '9.913', '9.800', '—']);
});

it('team rank counts higher averages on the same event, and equal ones share a place', () => {
    const at = (gymnastId: number, event: string, average: number) => ({ gymnastId, event, average });
    const team = [at(1, 'vault', 9.8), at(2, 'vault', 9.9), at(3, 'vault', 9.8), at(4, 'vault', 9.7), at(2, 'beam', 9.9)];
    expect(teamRanks(1, team)).toEqual({ vault: { place: 2, of: 4 } });
    expect(teamRanks(3, team).vault?.place).toBe(2);
    expect(teamRanks(4, team).vault?.place).toBe(4);
});

it('says improving or steady from the two halves of the season, and nothing when she is getting worse or has too few scores', () => {
    const word = (...oldestFirst: (number | null)[]) => trendWord(on(...oldestFirst.reverse()), 'vault');
    expect(word(9.7, 9.7, 9.7, 9.9, 9.9, 9.9)).toBe('Improving');
    expect(word(9.8, 9.825, 9.8, 9.825, 9.8)).toBe('Steady');
    expect(word(9.9, 9.9, 9.9, 9.7, 9.7, 9.7)).toBeNull();
    // The middle meet counts in the first half.
    expect(word(9.7, 9.7, 9.85, 9.8, 9.8)).toBe('Improving');
    expect(word(9.7, null, null, null, 9.9, 9.9)).toBeNull();
    expect(word(null, null, null, 9.7, 9.8, 9.9)).toBeNull();
});

it('has where each transfer came from, newest first, and it matches her 2026 school', async () => {
    const { transfersOf } = await import('../../frontend/src/lib/transfers');
    const file = (await import('../../frontend/src/lib/transfers.json')).default;
    for (const id of Object.keys(file.from)) {
        const transfers = transfersOf(Number(id));
        const seasons = transfers.map((t) => t.season);
        expect(seasons, id).toEqual([...new Set(seasons)].sort((a, b) => b - a));
        for (const { school } of transfers) {
            expect(school.shortName, id).toBeTruthy();
            expect(existsSync(new URL(`../../frontend/public/${school.logoUrl}`, import.meta.url)), school.logoUrl!).toBe(true);
        }
    }
    // The pop-up doesn't name the school beside her 2026 scores, so this line has to.
    for (const [id, school] of Object.entries(meets2026.movedFrom)) {
        const names = meets2026.names as Record<string, string>;
        expect(transfersOf(Number(id)).find((t) => t.season === 2027)?.school.shortName, id).toBe(names[school]);
    }
    expect(transfersOf(-1)).toEqual([]);
});
