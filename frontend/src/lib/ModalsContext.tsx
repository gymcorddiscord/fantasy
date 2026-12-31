/**
 * Global open/close state for the two flows that used to be full pages
 * (Create League, Build Your Roster) and are now modals instead — so opening
 * either one doesn't navigate away from, and lose, whatever the player was
 * already looking at underneath. Triggered from anywhere (header, View
 * League, Home) via the hooks below; rendered once at the app shell level.
 */
import { createContext, useContext, useState, useCallback, ReactNode } from 'react';

/** Pages of the create league form that something new can be pointed out on. */
export type CreateLeaguePage = 'draft' | 'wheel' | 'pool';

interface ModalsState {
    createLeagueOpen: boolean;
    openCreateLeague: () => void;
    /** Opens it with the league's name filled in. */
    openCreateLeagueNamed: (name: string) => void;
    /** The name to fill in, or '' for none. */
    createLeagueName: string;
    /** Opens it on one page, to point at something there (HostNews.tsx). */
    showCreateLeague: (page: CreateLeaguePage) => void;
    /** The page it's showing that way. */
    createLeaguePage: CreateLeaguePage | null;
    closeCreateLeague: () => void;
    /** Which team's roster the Build Your Roster modal is open for — null when closed. */
    rosterMembershipId: number | null;
    openRoster: (membershipId: number) => void;
    closeRoster: () => void;
}

const ModalsContext = createContext<ModalsState | undefined>(undefined);

export function ModalsProvider({ children }: { children: ReactNode }) {
    const [createLeagueOpen, setCreateLeagueOpen] = useState(false);
    const [rosterMembershipId, setRosterMembershipId] = useState<number | null>(null);

    const [createLeagueName, setCreateLeagueName] = useState('');

    const openCreateLeagueNamed = useCallback((name: string) => {
        setCreateLeagueName(name);
        setCreateLeagueOpen(true);
    }, []);
    const openCreateLeague = useCallback(() => openCreateLeagueNamed(''), [openCreateLeagueNamed]);
    const [createLeaguePage, setCreateLeaguePage] = useState<CreateLeaguePage | null>(null);
    const showCreateLeague = useCallback((page: CreateLeaguePage) => {
        setCreateLeaguePage(page);
        openCreateLeague();
    }, [openCreateLeague]);
    const closeCreateLeague = useCallback(() => {
        setCreateLeagueOpen(false);
        setCreateLeaguePage(null);
    }, []);
    const openRoster = useCallback((membershipId: number) => setRosterMembershipId(membershipId), []);
    const closeRoster = useCallback(() => setRosterMembershipId(null), []);

    return (
        <ModalsContext.Provider
            value={{ createLeagueOpen, openCreateLeague, openCreateLeagueNamed, createLeagueName, showCreateLeague, createLeaguePage, closeCreateLeague, rosterMembershipId, openRoster, closeRoster }}
        >
            {children}
        </ModalsContext.Provider>
    );
}

export function useModals(): ModalsState {
    const ctx = useContext(ModalsContext);
    if (!ctx) throw new Error('useModals must be used inside ModalsProvider');
    return ctx;
}
