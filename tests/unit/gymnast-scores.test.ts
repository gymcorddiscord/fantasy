import { expect, it, vi } from 'vitest';
import type { MeetScores } from '../../frontend/src/lib/gymnastScores';

vi.mock('../../frontend/src/lib/supabase', () => ({ supabase: {} }));
const { summarize } = await import('../../frontend/src/lib/gymnastScores');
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
