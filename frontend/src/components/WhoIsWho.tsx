import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dropdown } from 'gymcord-design-system';
import { useAliasNames } from '../lib/aliases';
import type { Gymnast } from '../lib/api';
import { SchoolLogo } from './SchoolLogo';
import { TeamBadge } from './TeamBadge';
import '../styles/aliases.css';

const TURN_MS = 300;

export interface WhoTeam {
    id: number;
    name: string;
    color1: string | null;
    color2: string | null;
    /** In the order they were picked. */
    gymnasts: Gymnast[];
}

/**
 * After a draft of aliases, one team at a time: every alias, and then the gymnast it stood for turns up beside it.
 * Only what's on screen turns, so nobody misses the ones further down.
 * For people who have no cards of their own to turn over, and for the other teams.
 */
export function WhoIsWho({ teams, onOpen, last, toTop }: { /** Shows the top of the list, on a page with something pinned above it. */ toTop?: () => void;  teams: WhoTeam[]; onOpen: (g: Gymnast) => void; /** Where to go after the last team. */ last?: ReactNode }) {
    const names = useAliasNames();
    const [at, setAt] = useState(0);
    /** How many gymnasts have turned up on each team. */
    const [shown, setShown] = useState<ReadonlyMap<number, number>>(new Map());
    const list = useRef<HTMLOListElement>(null);
    const top = useRef<HTMLDivElement>(null);
    const team = teams[Math.min(at, teams.length - 1)];
    const up = (team && shown.get(team.id)) ?? 0;
    const size = team?.gymnasts.length ?? 0;
    const id = team?.id;
    useEffect(() => {
        if (id === undefined || up >= size) return;
        const show = (n: number) => setShown((was) => new Map(was).set(id, n));
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return show(size);
        const timer = window.setInterval(() => {
            const rows = Array.from(list.current?.children ?? [], (row) => row.getBoundingClientRect());
            // Nothing has a size while this is on a tab that isn't open.
            if (!rows[up]?.height || rows[up].top > window.innerHeight - 24) return;
            // Any that were scrolled past are up already.
            const past = rows.filter((r) => r.bottom < 0).length;
            show(Math.max(past, up + 1));
        }, TURN_MS);
        return () => window.clearInterval(timer);
    }, [id, up, size]);
    if (!team) return null;
    const next = teams[at + 1];
    function go(i: number, scroll = false) {
        setAt(i);
        if (!scroll) return;
        top.current?.focus({ preventScroll: true });
        if (toTop) toTop();
        else top.current?.scrollIntoView({ block: 'start' });
    }
    return (
        <div className="who" ref={top} tabIndex={-1} role="group" aria-label={`${team.name}, team ${at + 1} of ${teams.length}`}>
            <div className="who__pick">
                <TeamBadge color1={team.color1} color2={team.color2} size="sm" />
                <Dropdown options={teams.map((t, i) => ({ value: String(i), label: t.name }))} value={String(at)} onChange={(v) => go(Number(v))} />
                <span className="who__n">
                    {at + 1} of {teams.length}
                </span>
            </div>
            <ol key={team.id} ref={list} className={`who__list${up < size ? ' who__list--new' : ''}`}>
                {team.gymnasts.map((g, i) => (
                    <li key={g.id}>
                        <button type="button" className="al-row" disabled={i >= up} onClick={() => onOpen(g)}>
                            <span className="al-name">{names.get(g.id)}</span>
                            {i < up ? (
                                <span className="al-who">
                                    <SchoolLogo team={g.team} size={22} />
                                    <span>
                                        {g.firstName} {g.lastName}
                                    </span>
                                </span>
                            ) : (
                                <span className="who__q">?</span>
                            )}
                        </button>
                    </li>
                ))}
            </ol>
            {next ? (
                <button type="button" className="gds-button gds-button--primary who__next" onClick={() => go(at + 1, true)}>
                    Next: {next.name}
                </button>
            ) : (
                last
            )}
        </div>
    );
}
