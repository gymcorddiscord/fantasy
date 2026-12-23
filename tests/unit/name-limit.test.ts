import { expect, test } from 'vitest';
import { limitName, NAME_MAX, nameCount } from '../../frontend/src/lib/names';

test('new names stop at the limit', () => {
    expect(limitName('Vault Vixens', '')).toBe('Vault Vixens');
    expect(limitName('x'.repeat(40), 'x')).toBe('x'.repeat(NAME_MAX));
    expect(limitName('🤸'.repeat(30), '')).toBe('🤸'.repeat(NAME_MAX));
});

test('a longer name saved before the limit can stay or get shorter, not longer', () => {
    const old = 'x'.repeat(35);
    expect(limitName(old + 'y', old)).toBe(old);
    expect(limitName('x'.repeat(34), old)).toBe('x'.repeat(34));
});

test('the count can wait until the name gets long', () => {
    expect(nameCount('Vault Vixens')).toBe('12/28');
    expect(nameCount('Vault Vixens', true)).toBeUndefined();
    expect(nameCount('x'.repeat(20), true)).toBe('20/28');
});
