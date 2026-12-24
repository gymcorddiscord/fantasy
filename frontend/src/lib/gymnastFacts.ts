import { useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { supabase } from './supabase';

/** From members' own list. Only signed-in members can read it. */
export interface GymnastFacts {
    /** "Home state: Florida" or "Home country: Canada (Ontario)". */
    home: string | null;
    /** Her country without its province. Null if she's from the US. */
    country: string | null;
    /** The outline of her home state or country, on a 256 grid. Null if there isn't one, or it didn't load. */
    shape: string | null;
    elite: boolean;
    major: string | null;
}

/** Null until loaded, when we have none, and if they can't be loaded. */
export function useGymnastFacts(gymnastId: number | undefined): GymnastFacts | null {
    const { user } = useAuth();
    const [facts, setFacts] = useState<GymnastFacts | null>(null);
    useEffect(() => {
        setFacts(null);
        if (gymnastId == null || !user) return;
        let cancelled = false;
        supabase
            .from('gymnast_facts')
            .select('home_state, home_country, elite, major')
            .eq('gymnast_id', gymnastId)
            .maybeSingle()
            .then(async ({ data }) => {
                if (!data) return;
                // All the shapes together are too big for every page, so they come when one's needed.
                const shapes = data.home_state || data.home_country ? (await import('./homeShapes.json').catch(() => null))?.default : null;
                if (cancelled) return;
                const country: string | null = data.home_country?.replace(/ \(.*/, '') ?? null;
                const of: Record<string, string> | undefined = country ? shapes?.countries : shapes?.states;
                const shape = of?.[country ?? data.home_state] ?? null;
                const home = data.home_state ? `Home state: ${data.home_state}` : data.home_country ? `Home country: ${data.home_country}` : null;
                setFacts({ home, country, shape, elite: data.elite, major: data.major });
            });
        return () => {
            cancelled = true;
        };
    }, [gymnastId, user?.id]);
    return facts;
}
