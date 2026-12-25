import { expect, it } from 'vitest';
import { injuryParts } from '../../frontend/src/lib/injury';

const says = (status: 'short_term' | 'long_term', note?: string | null) => {
    const { label, what, noTimeline } = injuryParts(status, note);
    return [label, what, noTimeline ? 'timeline unknown' : ''].filter(Boolean).join(' | ');
};

it('says how bad an injury is, what it is and if nobody knows for how long', () => {
    expect(says('short_term', 'Ruptured left thumb ligament (timeline unknown)')).toBe('Injured | Ruptured left thumb ligament | timeline unknown');
    expect(says('short_term', 'Boot (side unknown) (timeline unknown)')).toBe('Injured | Boot (side unknown) | timeline unknown');
    expect(says('short_term', 'Concussion')).toBe('Day-to-day | Concussion');
    expect(says('long_term', 'Torn left Achilles')).toBe('Out long term | Torn left Achilles');
});

it('never says injured twice, and gives no reason where none is saved', () => {
    expect(says('short_term', 'Unknown injury (timeline unknown)')).toBe('Injured | timeline unknown');
    expect(says('short_term', null)).toBe('Injured');
    expect(says('long_term', ' ')).toBe('Out long term');
});
