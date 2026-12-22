/**
 * React context for the current user, backed by Supabase Auth. Session
 * state is loaded on mount and kept in sync via onAuthStateChange (which
 * also fires after the Discord OAuth redirect completes).
 */
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { supabase } from './supabase';
import type { User } from './api';
import { setClockOffset } from './season';
import { isKeptOut, type Outsider } from './membership';

interface AuthState {
    /** Null for outsiders too, so every page treats them as logged out. */
    user: User | null;
    /** Logged in, but not in the Gymcord Discord server. */
    outsider: Outsider | null;
    loading: boolean;
    signInWithDiscord: () => Promise<void>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

/** The signed-in person's own Discord photo at header size, or null if Discord didn't send one. */
function discordPhoto(url: unknown): string | null {
    if (typeof url !== 'string' || !url.startsWith('https://cdn.discordapp.com/')) return null;
    const photo = new URL(url);
    photo.searchParams.set('size', '64');
    return photo.href;
}

async function loadUser(): Promise<{ user: User | null; outsider: Outsider | null }> {
    const {
        data: { session }
    } = await supabase.auth.getSession();
    if (!session?.user) {
        setClockOffset(0);
        return { user: null, outsider: null };
    }

    // QA time travel: the server's app_now() includes this user's clock
    // offset, if they have one. Measure it so the screens agree with the
    // database's lock rules.
    const before = Date.now();
    const [{ data: serverNow, after }, { data: profile }, keptOut] = await Promise.all([
        supabase.rpc('app_now').then((r) => ({ data: r.data, after: Date.now() })),
        supabase.from('profiles').select('display_name, role').eq('id', session.user.id).single(),
        isKeptOut().catch(() => false)
    ]);
    if (typeof serverNow === 'string') {
        const offset = new Date(serverNow).getTime() - (before + after) / 2;
        setClockOffset(Math.abs(offset) > 60000 ? offset : 0);
    }

    const displayName = profile?.display_name || session.user.user_metadata?.full_name || 'Player';
    if (keptOut) return { user: null, outsider: { displayName } };

    return {
        user: {
            id: session.user.id,
            email: session.user.email ?? null,
            displayName,
            photoUrl: discordPhoto(session.user.user_metadata?.avatar_url),
            role: profile?.role || 'player'
        },
        outsider: null
    };
}

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [outsider, setOutsider] = useState<Outsider | null>(null);
    const [loading, setLoading] = useState(true);

    const refresh = useCallback(async () => {
        const next = await loadUser();
        // Supabase re-announces the session whenever the tab regains focus.
        // Keep the same object when nothing changed, so nothing redraws for it.
        setUser((prev) => (prev && next.user && JSON.stringify(prev) === JSON.stringify(next.user) ? prev : next.user));
        setOutsider(next.outsider);
    }, []);

    useEffect(() => {
        (async () => {
            await refresh();
            setLoading(false);
        })();

        const {
            data: { subscription }
        } = supabase.auth.onAuthStateChange(() => {
            refresh();
        });
        return () => subscription.unsubscribe();
    }, [refresh]);

    const signInWithDiscord = useCallback(async () => {
        // Redirect back to the bare site root, not a specific route: Supabase
        // appends the OAuth result as its own URL hash fragment, which would
        // collide with HashRouter's use of "#" for client-side routing if we
        // baked a route (like "#/home") into this URL. Once the session is
        // picked up, the app itself routes signed-in users to /home (see
        // RedirectIfAuthed in App.tsx).
        await supabase.auth.signInWithOAuth({
            provider: 'discord',
            options: { redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}` }
        });
    }, []);

    const logout = useCallback(async () => {
        await supabase.auth.signOut();
        setUser(null);
        setOutsider(null);
    }, []);

    return (
        <AuthContext.Provider value={{ user, outsider, loading, signInWithDiscord, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth(): AuthState {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
    return ctx;
}
