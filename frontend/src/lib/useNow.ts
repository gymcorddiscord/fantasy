import { useEffect, useState } from 'react';
import { now } from './season';

/**
 * The time right now (ms), kept up to date while the page is open. Every countdown reads it.
 * Don't add time passed to `season.now` instead: that moves forward by itself, so the time would count twice.
 */
export function useNow(every = 1000): number {
    const [, tick] = useState(0);
    useEffect(() => {
        const update = () => tick((n) => n + 1);
        // Phones stop timers in the background, so catch up as soon as someone comes back.
        const onVisible = () => !document.hidden && update();
        const id = window.setInterval(update, every);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            window.clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [every]);
    return now().getTime();
}
