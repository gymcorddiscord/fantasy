import { expect, test } from 'vitest';
import { sameShape } from '../../frontend/src/lib/kept';

test('a value from an older version only counts if it still looks the same', () => {
    const start = { schools: [], hidden: ['long'], name: '' };
    expect(sameShape({ schools: ['utah'], hidden: [], name: 'x' }, start)).toBe(true);
    expect(sameShape({ schools: ['utah'], hidden: [] }, start)).toBe(false);
    expect(sameShape({ schools: 'utah', hidden: [], name: '' }, start)).toBe(false);
    expect(sameShape({ schools: [], hidden: [], name: '', more: 1 }, start)).toBe(false);
    expect(sameShape(new Set([1]), new Set())).toBe(true);
    expect(sameShape([1], new Set())).toBe(false);
    expect(sameShape(null, start)).toBe(false);
    expect(sameShape('2026', 2026)).toBe(false);
});
