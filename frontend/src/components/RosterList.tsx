import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button, SearchBar, SearchIcon, Text } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { api, Gymnast } from '../lib/api';
import { Event, EVENTS, EVENT_LONG, EVENT_SHORT } from '../lib/lineups';
import { rankBySearch } from '../lib/search';
import { tradeErrorMessage } from '../lib/trades';
import { useSeason } from '../lib/SeasonContext';
import { useClubHighs } from '../lib/clubHighs';
import { rowStats } from '../lib/poolStats';
import { GymnastLine, hasScores } from '../pages/Trades';
import { GymnastSheet } from './GymnastSheet';
import { RemoveIcon } from './RowIcons';
import { useToast } from './Toast';

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;

/**
 * Your gymnasts: school logo, year and every event's average.
 * A tap on a name opens her stats. VT, UB, BB and FX sort by that event, and the search icon finds a name or school.
 * Only leagues that drafted outside the site see this. They have no order to set, so nothing is dragged here (Christa, Dec 23 2026),
 * and they get asked before removing someone: the X on a draft list doesn't ask.
 */
export function RosterList({ gymnasts, leagueId, memberId, placeholders, freshmen, canRemove, onChange }: { gymnasts: Gymnast[]; leagueId: number; memberId: number; placeholders: number; /** Everyone in this league is a freshman. */ freshmen: boolean; canRemove: boolean; onChange: (next: Gymnast[]) => void }) {
    const toast = useToast();
    const season = useSeason();
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    const [sort, setSort] = useState<Event | null>(null);
    const clubHighs = useClubHighs(freshmen);
    /** Freshmen have no college scores yet, so a league of them shows their Level 10 highs. */
    const stats = (g: Gymnast) => (freshmen && !hasScores(g) ? rowStats(g, 'club', 'all', null, clubHighs.get(g.id), false) : undefined);
    /** What's typed in the search, or null while it's closed. */
    const [query, setQuery] = useState<string | null>(null);
    /** Who the X was tapped for, until they say yes or no. */
    const [asking, setAsking] = useState<Gymnast | null>(null);
    const [removed, setRemoved] = useState<{ g: Gymnast; order: Gymnast[] } | null>(null);
    const searchRef = useRef<HTMLDivElement>(null);
    const searchButton = useRef<HTMLButtonElement>(null);
    const latest = useRef(gymnasts);
    latest.current = gymnasts;

    const searching = Boolean(query?.trim());
    const shown = useMemo(() => {
        // Level 9 is scored more easily, so it isn't ranked with Level 10.
        const club = (g: Gymnast) => (freshmen && clubHighs.get(g.id)?.level === '10' ? clubHighs.get(g.id)!.events[sort!] : null);
        const score = (g: Gymnast) => g.eventAverages[sort!] ?? club(g) ?? -1;
        const ordered = sort ? [...gymnasts].sort((a, b) => score(b) - score(a)) : gymnasts;
        return searching ? rankBySearch(ordered, query!) : ordered;
    }, [gymnasts, sort, query, searching, freshmen, clubHighs]);

    function change(next: Gymnast[]) {
        latest.current = next;
        onChange(next);
    }

    function toggleSearch() {
        if (query !== null) return setQuery(null);
        // Drawn right away: phones only bring up the keyboard if the box gets focus during the tap.
        flushSync(() => setQuery(''));
        searchRef.current?.querySelector('input')?.focus();
    }

    async function remove(g: Gymnast) {
        const order = latest.current;
        change(order.filter((x) => x.id !== g.id));
        try {
            await api.removeFromRoster(memberId, g.id);
            setRemoved({ g, order });
        } catch (e) {
            change(order);
            toast(tradeErrorMessage(e), 'warning');
        }
    }

    async function undo() {
        if (!removed) return;
        const { g, order } = removed;
        setRemoved(null);
        try {
            await api.addToRoster(leagueId, memberId, g.id);
            // Anyone added or removed since then stays that way.
            const now = latest.current;
            const back = order.filter((x) => x.id === g.id || now.some((n) => n.id === x.id));
            const next = [...back, ...now.filter((n) => !back.some((x) => x.id === n.id))];
            change(next);
            await api.reorderRoster(leagueId, memberId, next.map((x) => x.id));
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        }
    }

    return (
        <>
            <div className="dls__bar" role="status">
                {removed && (
                    <>
                        <span>Removed {fullName(removed.g)}</span>
                        <button type="button" onClick={undo}>
                            Undo
                        </button>
                    </>
                )}
            </div>
            {query !== null && (
                <div
                    className="rl-search"
                    ref={searchRef}
                    onKeyDown={(e) => {
                        if (e.key !== 'Escape') return;
                        setQuery(null);
                        searchButton.current?.focus();
                    }}
                >
                    <SearchBar value={query} onChange={setQuery} placeholder="Search your gymnasts" />
                </div>
            )}
            <div className="rl-heads">
                <button type="button" ref={searchButton} className="rl-find" aria-label="Search your gymnasts" title="Search your gymnasts" aria-expanded={query !== null} onClick={toggleSearch}>
                    <SearchIcon size={20} />
                </button>
                {sort && (
                    <button type="button" className="rl-reset" onClick={() => setSort(null)}>
                        Clear sort
                    </button>
                )}
                <div className="ev-heads" role="group" aria-label="Sort by event">
                    {EVENTS.map((e) => (
                        <button key={e} type="button" aria-pressed={sort === e} aria-label={`${EVENT_SHORT[e]}, sort by ${EVENT_LONG[e].toLowerCase()}`} onClick={() => setSort(sort === e ? null : e)}>
                            {EVENT_SHORT[e]}
                        </button>
                    ))}
                </div>
            </div>
            {searching && shown.length === 0 && <p className="dl-hint">No gymnasts match.</p>}
            <ol className="dls__list">
                {shown.map((g) => (
                    <li key={g.id}>
                        <GymnastLine g={g} onOpen={setSheet} aaTotal injuryIcon year logoOnly stats={stats(g)} />
                        {canRemove && (
                            <button type="button" className="dl-remove" aria-label={`Remove ${fullName(g)}`} onClick={() => setAsking(g)}>
                                <RemoveIcon />
                            </button>
                        )}
                    </li>
                ))}
            </ol>
            {placeholders > 0 && !searching && (
                <ul className="dls__list rl-placeholders">
                    {Array.from({ length: placeholders }, (_, i) => (
                        <li key={i}>Placeholder</li>
                    ))}
                </ul>
            )}
            <Dialog
                open={asking !== null}
                onClose={() => setAsking(null)}
                title="Remove gymnast"
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setAsking(null)}>
                            Cancel
                        </Button>
                        <Button
                            className="btn-danger"
                            onClick={() => {
                                setAsking(null);
                                remove(asking!);
                            }}
                        >
                            Remove
                        </Button>
                    </>
                }
            >
                {asking && <Text>Are you sure you want to remove {fullName(asking)} from your league?</Text>}
            </Dialog>
            <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />
        </>
    );
}
