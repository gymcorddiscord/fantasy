import { useCallback, useEffect, useRef, useState } from 'react';
// Made with ElevenLabs, which is credited on the Credits page. The silent end is cut off.
import turnSoundUrl from '../assets/your-turn.mp3';

const KEY = 'gymcord-draft-sound';
/** A sound that starts later than this after your turn does would be confusing, so it's skipped. */
const LATE_MS = 2000;

/** Reads and writes fail when the browser blocks storage. The sound still works then, it just isn't remembered. */
function isOff(): boolean {
    try {
        return localStorage.getItem(KEY) === 'off';
    } catch {
        return false;
    }
}
function save(off: boolean) {
    try {
        if (off) localStorage.setItem(KEY, 'off');
        else localStorage.removeItem(KEY);
    } catch {
        // Not remembered.
    }
}

/**
 * The sound for "it's your turn", and for the league host when it's time to start the draft. Browsers only allow sound after a tap or key
 * press on the page, so `on` stays false until then, even if it isn't muted.
 */
export function useTurnSound() {
    const [muted, setMuted] = useState(isOff);
    const [ready, setReady] = useState(false);
    const ctxRef = useRef<AudioContext | null>(null);
    const clipRef = useRef<Promise<AudioBuffer> | null>(null);
    const mutedRef = useRef(muted);
    mutedRef.current = muted;

    useEffect(() => {
        if (!('AudioContext' in window)) return;
        const ctx = new AudioContext();
        ctxRef.current = ctx;
        // Loaded up front, so it's ready the moment your turn starts.
        clipRef.current = fetch(turnSoundUrl).then((r) => r.arrayBuffer()).then((data) => ctx.decodeAudioData(data));
        clipRef.current.catch(() => {});
        const update = () => setReady(ctx.state === 'running');
        const unlock = () => {
            if (ctx.state !== 'running') ctx.resume().catch(() => {});
        };
        update();
        ctx.addEventListener('statechange', update);
        // Kept on for the whole draft: phones stop the sound again after a call or a locked screen.
        document.addEventListener('click', unlock, true);
        document.addEventListener('keydown', unlock, true);
        // Phones also stop it while the screen is locked or another app is open. After one tap, it can start again without another.
        const onVisible = () => {
            if (!document.hidden) unlock();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            ctx.removeEventListener('statechange', update);
            document.removeEventListener('click', unlock, true);
            document.removeEventListener('keydown', unlock, true);
            document.removeEventListener('visibilitychange', onVisible);
            ctxRef.current = null;
            ctx.close().catch(() => {});
        };
    }, []);

    const start = useCallback(async () => {
        const ctx = ctxRef.current;
        const clip = await clipRef.current?.catch(() => null);
        if (!ctx || !clip || ctx.state !== 'running') return;
        const source = ctx.createBufferSource();
        source.buffer = clip;
        source.connect(ctx.destination);
        source.start();
    }, []);

    const play = useCallback(() => {
        const ctx = ctxRef.current;
        if (!ctx || mutedRef.current) return;
        if (ctx.state === 'running') {
            start();
            return;
        }
        // Your turn can start just as you come back to the page, before the sound has. Before the first tap, this waits until it's too late to play.
        const asked = Date.now();
        ctx.resume().then(() => {
            if (Date.now() - asked < LATE_MS && !mutedRef.current) start();
        }, () => {});
    }, [start]);

    /**
     * Plays it `ms` from now. The sound's own clock does the waiting, because browsers slow a page's
     * timers to once a minute when another tab is open. Returns how to call it off.
     */
    const playIn = useCallback((ms: number) => {
        const asked = Date.now();
        let source: AudioBufferSourceNode | null = null;
        let off = false;
        clipRef.current?.then((clip) => {
            const ctx = ctxRef.current;
            const wait = ms - (Date.now() - asked);
            if (off || !ctx || wait < -LATE_MS) return;
            source = ctx.createBufferSource();
            source.buffer = clip;
            source.connect(ctx.destination);
            source.start(ctx.currentTime + Math.max(0, wait) / 1000);
        }, () => {});
        return () => {
            off = true;
            source?.stop();
        };
    }, []);

    const on = ready && !muted;
    /** Turning it on plays it once, so you know what to listen for. */
    const toggle = useCallback(() => {
        const ctx = ctxRef.current;
        setMuted(on);
        save(on);
        if (on) return;
        ctx?.resume().then(start, () => {});
    }, [on, start]);

    return { on, play, playIn, toggle };
}
