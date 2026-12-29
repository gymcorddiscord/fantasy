import { useEffect, useRef, useState } from 'react';
import { DraftState, totalPicks } from './liveDraft';

/**
 * About how long until every pick is in (ms), or null when no draft is on.
 * It starts by expecting half the clock for each pick, then goes by how fast
 * this draft is really moving.
 */
export function useDraftTimeLeft(s: DraftState): number | null {
    const n = s.picks.length;
    const live = s.phase === 'live';
    const paused = s.pausedMs != null;
    const [, tick] = useState(0);
    const pace = useRef({ ms: 0, picks: 0 });
    /** When this turn started, and whether a pause has spoiled its timing. */
    const turn = useRef({ n, at: Date.now(), spoiled: true });
    const held = useRef<number | null>(null);

    if (turn.current.n !== n) {
        const made = n - turn.current.n;
        const took = Date.now() - turn.current.at;
        // Skipping ahead in a practice draft says nothing about anyone's speed.
        if (made > 0 && !turn.current.spoiled && took / made > 300) {
            pace.current.ms += Math.min(took, made * s.seconds * 1000);
            pace.current.picks += made;
        }
        turn.current = { n, at: Date.now(), spoiled: false };
    }
    if (paused) turn.current.spoiled = true;

    useEffect(() => {
        if (!live || paused) return;
        const id = window.setInterval(() => tick((x) => x + 1), 5000);
        return () => window.clearInterval(id);
    }, [live, paused]);

    // A slow draft shows when it ends instead.
    if (!live || s.slow) return null;
    if (paused && held.current != null) return held.current;
    const guess = s.teams.length;
    const each = (guess * s.seconds * 500 + pace.current.ms) / (guess + pace.current.picks);
    const left = totalPicks(s) - n;
    held.current = Math.max(0, each - (Date.now() - turn.current.at)) + (left - 1) * each;
    return held.current;
}

export function formatTimeLeft(ms: number): string {
    const minutes = Math.round(ms / 60000);
    if (minutes < 1) return 'under a minute';
    if (minutes < 60) return `about ${minutes} min`;
    return `about ${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}
