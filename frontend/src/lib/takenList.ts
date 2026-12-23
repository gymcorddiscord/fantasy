const KEY = 'gymcord-taken-gymnasts';

/** Gymnast ids someone said are already taken in their draft. Kept in this browser only. */
export function loadTaken(): Set<number> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
        return new Set(Array.isArray(saved) ? saved.filter((id): id is number => typeof id === 'number') : []);
    } catch {
        return new Set();
    }
}

export function saveTaken(ids: ReadonlySet<number>): void {
    try {
        if (ids.size > 0) localStorage.setItem(KEY, JSON.stringify([...ids]));
        else localStorage.removeItem(KEY);
    } catch {
        // Can't be saved (private mode etc.): it still works until the page is closed.
    }
}
