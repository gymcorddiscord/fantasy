import { useState } from 'react';
import type { Gymnast, League } from '../lib/api';
import type { DraftState } from '../lib/liveDraft';
import { fitRounds, roundName, roundsRule, rowsLeft, themeAt, useRoundInfo, useRounds, type Round } from '../lib/roundThemes';
import { Chevron } from './RoundThemes';
import { FullScreen } from './PickPage';
import '../styles/round-themes.css';

type Themed = Pick<DraftState, 'teams' | 'themes' | 'themesSpun' | 'themeOrder' | 'wheel' | 'phase' | 'rounds'>;

/** In the card on top of the draft room: this round's theme, and the way to all of them. */
export function ThemeLine({ s, round, onOpen }: { s: Themed; round: number; onOpen: () => void }) {
    const now = themeAt(s, round);
    if (!now) return null;
    return (
        <button type="button" className="rt-line" onClick={onOpen}>
            <strong>{roundName(now)}</strong>
            <span className="rt-line__next">{round + 1 >= s.rounds ? 'Last round' : s.themesSpun ? 'All themes' : `Next: ${roundName(themeAt(s, round + 1))}`}</span>
            <Chevron />
        </button>
    );
}

/** Every round: who you got, and how many on your draft list fit the ones still to come. Tapping one shows who fits it. */
export function RoundsSheet({ s, round, pick, listed, onShow, onClose }: {
    s: Themed;
    /** The one that's on, counting from 0. Null before the draft. */
    round: number | null;
    /** Who you drafted in a round. */
    pick?: (round: number) => Gymnast | undefined;
    /** How many on your draft list fit this theme. Null where a list doesn't matter. */
    listed?: (r: Round) => number | null;
    onShow?: (r: Round) => void;
    onClose: () => void;
}) {
    const rows = s.themes ?? [];
    const spun = Boolean(s.themesSpun);
    const known = spun ? Array.from({ length: s.themeOrder?.length ?? 0 }, (_, i) => i) : rows.map((_, i) => i);
    const line = (r: Round, i: number | null) => {
        const past = i !== null && round !== null && i < round;
        const got = i !== null ? pick?.(i) : undefined;
        const mine = past || got ? null : listed?.(r) ?? null;
        const text = got ? `${got.firstName} ${got.lastName}` : mine === null ? null : mine === 0 ? 'None on your list' : `${mine} on your list`;
        const inside = (
            <>
                {i !== null && <span className="rt__n">{i + 1}</span>}
                <span className={r.t ? 'rt__name' : 'rt__name rt__name--any'}>
                    {roundName(r)}
                    {i === round && i !== null && <small>Now</small>}
                </span>
                {text && <span className={`rt__count${mine === 0 ? ' rt__few' : ''}`}>{text}</span>}
            </>
        );
        const look = `rt__row${i !== null && i === round ? ' rt__row--now' : ''}${past ? ' rt__row--past' : ''}`;
        return onShow && !past ? (
            <button type="button" className={look} aria-current={(i !== null && i === round) || undefined} onClick={() => onShow(r)}>
                {inside}
                <Chevron />
            </button>
        ) : (
            <div className={look}>{inside}</div>
        );
    };
    return (
        <FullScreen title={spun ? 'Themes' : 'Rounds'} name={spun ? 'Themes' : 'Rounds'} onClose={onClose}>
            <div className="rt__sheet">
                {known.length > 0 && (
                    <ol className="rt__list">
                        {known.map((i) => (
                            <li key={i}>{line(themeAt(s, i) ?? {}, i)}</li>
                        ))}
                    </ol>
                )}
                {spun && rowsLeft(s).length > 0 && (
                    <>
                        <h3>Themes left</h3>
                        <ul className="rt__list">
                            {rowsLeft(s).map((row) => (
                                <li key={row}>{line(rows[row], null)}</li>
                            ))}
                        </ul>
                    </>
                )}
            </div>
        </FullScreen>
    );
}

/** For rules and settings: what theme rounds are, and a way to see them all. */
export function SeeRounds({ themes, spun, size, listed, rule = true }: { themes: Round[]; spun: boolean; size: number; listed?: (r: Round) => number | null; rule?: boolean }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            {rule && `${roundsRule(spun)} `}
            <button type="button" className="dl-link" onClick={() => setOpen(true)}>
                See the themes
            </button>
            {open && <RoundsSheet s={{ teams: [], themes: fitRounds(themes, size), themesSpun: spun, themeOrder: [], phase: 'lobby', rounds: size }} round={null} listed={listed} onClose={() => setOpen(false)} />}
        </>
    );
}

/** Under "Your draft list": whether it has someone for every round. */
export function ListRounds({ league, list }: { league: League; list: Gymnast[] }) {
    const themes = useRounds(league) ?? [];
    const info = useRoundInfo(league.id, true, league.roundThemes);
    const fitting = (r: Round) => (r.t ? list.filter((g) => info?.fits.get(r.t!)?.has(g.id)).length : list.length);
    const missing = info ? themes.filter((r) => fitting(r) === 0).length : 0;
    return (
        <p className="dls__sub rt-list">
            {!info || list.length === 0 ? 'Every round has its own theme.' : missing === 0 ? 'Your list has someone for every round.' : `${missing} of the ${themes.length} rounds ${missing === 1 ? 'has' : 'have'} nobody on your list.`}{' '}
            <SeeRounds themes={themes} spun={league.themesSpun} size={league.rosterSize} listed={info && list.length > 0 ? fitting : undefined} rule={false} />
        </p>
    );
}
