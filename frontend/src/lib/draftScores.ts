/** The score someone last picked while drafting, kept in this browser so it's still picked on their next turn. */
const KEYS = { pool: 'gymcord-draft-sort', list: 'gymcord-draft-list-score' };

/** `known` are the choices on the menu now, so one that's gone since falls back to averages. */
export function savedScore<T extends string>(where: keyof typeof KEYS, known: { value: T }[]): T | 'scores' {
    try {
        const saved = localStorage.getItem(KEYS[where]);
        return known.find((k) => k.value === saved)?.value ?? 'scores';
    } catch {
        return 'scores';
    }
}
export function saveScore(where: keyof typeof KEYS, score: string) {
    try {
        if (score === 'scores') localStorage.removeItem(KEYS[where]);
        else localStorage.setItem(KEYS[where], score);
    } catch {
        // Not remembered.
    }
}
