import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { useAuth } from './AuthContext';
import { DEFAULT_SEASON_WEEKS, seasonFor, seasonState, SeasonState } from './season';

const SeasonContext = createContext<SeasonState | undefined>(undefined);

/**
 * Season clock for the whole app: which season/week it is and when the open
 * week locks. Re-evaluates every 30 seconds so countdowns tick and a page
 * left open across Friday 9 AM ET flips to locked on its own.
 */
export function SeasonProvider({ children }: { children: ReactNode }) {
    const [lastWeek, setLastWeek] = useState(DEFAULT_SEASON_WEEKS);
    const [tick, setTick] = useState(0);
    // The QA clock offset is measured when the user signs in, so re-evaluate then.
    const { user, loading } = useAuth();

    useEffect(() => {
        const season = seasonFor();
        supabase
            .from('ncaa_meets')
            .select('week_number')
            .eq('season_year', season)
            .order('week_number', { ascending: false })
            .limit(1)
            .then(({ data }) => {
                const w = data?.[0]?.week_number;
                if (typeof w === 'number' && w >= 1) setLastWeek(w);
            });
        const update = () => setTick((t) => t + 1);
        // Phones stop timers in the background, so catch up as soon as someone comes back.
        const onVisible = () => !document.hidden && update();
        const id = window.setInterval(update, 30000);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            window.clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, []);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const state = useMemo(() => seasonState(lastWeek), [lastWeek, tick, user?.id, loading]);
    return <SeasonContext.Provider value={state}>{children}</SeasonContext.Provider>;
}

export function useSeason(): SeasonState {
    const ctx = useContext(SeasonContext);
    if (!ctx) throw new Error('useSeason must be used inside SeasonProvider');
    return ctx;
}
