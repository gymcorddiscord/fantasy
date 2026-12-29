import { expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { inOrder, pairKey, pairings, results, resultWords } from '../../frontend/src/lib/tradeList';
import { tradeErrorMessage, type WaiverClaim } from '../../frontend/src/lib/trades';

const g = (id: number, school = id) => ({ id, firstName: 'Gymnast', lastName: String(id), team: { id: school, shortName: `School ${school}` } }) as unknown as Gymnast;
const [A, B, C, D] = [g(1), g(2), g(11), g(12)];
const keys = (list: { key: string }[]) => list.map((p) => p.key);

it('lists everyone wanted for the first drop, then for the next', () => {
    expect(keys(pairings([A, B], [C, D], null, [C, D]).pairs)).toEqual(['1-11', '2-11', '1-12', '2-12']);
    expect(keys(pairings([A, B], [null, D], null, [C, D]).pairs)).toEqual(['1-0', '2-0', '1-12', '2-12']);
    expect(pairings([A], [], null, [C]).pairs).toEqual([]);
});

it('leaves out trades already on the list, and counts them', () => {
    const { pairs, known } = pairings([A, B], [C, D], null, [C, D], new Set([pairKey(1, 11), pairKey(9, 9)]));
    expect(keys(pairs)).toEqual(['2-11', '1-12', '2-12']);
    expect(known).toBe(1);
});

it('one per school: someone from a school you have only replaces that teammate', () => {
    const wanted = g(3, 11);
    const { pairs, known } = pairings([wanted, A], [null, C, D], 'one_per_school', [C, D]);
    expect(keys(pairs)).toEqual(['1-0', '3-11', '1-11', '1-12']);
    expect(known).toBe(0);
    expect(pairings([wanted], [C, D], null, [C, D]).pairs).toHaveLength(2);
});

it('keeps the player’s order when more trades are added', () => {
    const { pairs } = pairings([A, B], [C, D], null, [C, D]);
    expect(keys(inOrder(pairs, ['2-12', '1-11']))).toEqual(['2-12', '1-11', '2-11', '1-12']);
    expect(keys(inOrder(pairs, []))).toEqual(keys(pairs));
});

const claim = (id: number, runId: number, status: string, add: Gymnast, drop: Gymnast | null, resultNote: string | null): WaiverClaim =>
    ({ id, runId, rank: id, status, add, drop, resultNote, updatedAt: '' }) as WaiverClaim;

it('shows one result for each gymnast wanted, the best one', () => {
    const list = results([
        claim(1, 5, 'invalid', A, D, 'That drop was used by a claim that won'),
        claim(2, 5, 'won', A, C, 'Round 1'),
        claim(3, 5, 'invalid', B, C, 'That drop was used by a claim that won'),
        claim(4, 5, 'lost', B, D, 'Claimed by Beam Me Up'),
        claim(5, 4, 'lost', A, C, 'Claimed by Rival')
    ]);
    expect(list.map((r) => [r.add.id, r.status, r.drop?.id ?? null, r.note])).toEqual([
        [1, 'won', 11, 'Round 1'],
        [2, 'lost', null, 'She went to Beam Me Up'],
        [1, 'lost', 11, 'She went to Rival']
    ]);
});

it('never says claim, whatever the database says', () => {
    const notes = ['You already got this gymnast with another claim', 'Claimed by Team', 'Roster was full and the claim had no drop', 'That drop was used by a claim that won'];
    const errors = ['You can have up to 15 pending claims', 'This claim was already processed', 'You can only file claims for your own team', 'Waiver claims open when the season starts. Until Week 1 locks, change your roster from your roster page.', "She's the one you'd drop in a waiver claim. Change that claim first."];
    for (const n of notes) expect(resultWords(n)).not.toMatch(/claim/i);
    for (const message of errors) expect(tradeErrorMessage({ code: '23514', message })).not.toMatch(/claim/i);
    expect(tradeErrorMessage({ code: '23505', message: 'duplicate key' })).toBe('That trade is already on your list.');
    expect(resultWords('That gymnast is no longer in the draft pool')).toBe('That gymnast is no longer in the draft pool');
});
