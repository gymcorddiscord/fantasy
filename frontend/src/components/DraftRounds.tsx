import { useState } from 'react';
import type { Gymnast, League } from '../lib/api';
import type { DraftState } from '../lib/liveDraft';
import { fitRounds, ownRows, roundName, roundOf, roundsRule, rowsLeft, themeAt, themesBy, useRoundInfo, useRounds, type Round, type ThemesBy } from '../lib/roundThemes';
import { Chevron } from './RoundThemes';
import { FullScreen } from './PickPage';
import '../styles/round-themes.css';

type Themed = Pick<DraftState, 'teams' | 'order' | 'themes' | 'themesSpun' | 'themesOwn' | 'themeOrder' | 'wheel' | 'phase' | 'rounds'>;

/** In the card on top of the draft room: the theme of pick `n`, and the way to all of them. */
export function ThemeLine({ s, n, say, onOpen }: { s: Themed; n: number; /** In place of the theme, where everyone spins for their own: what to do or what's left on your wheel. */ say?: string; onOpen: () => void }) {
    const now = themeAt(s, n);
    if (!now && !say) return null;
    const next = s.themesOwn ? (say ? 'Your themes' : 'All themes') : roundOf(s, n) + 1 >= s.rounds ? 'Last round' : s.themesSpun ? 'All themes' : `Next: ${roundName(themeAt(s, n + s.teams.length))}`;
    return (
        <button type="button" className="rt-line" onClick={onOpen}>
            {say ? <span>{say}</span> : <strong>{roundName(now)}</strong>}
            <span className="rt-line__next">{next}</span>
            <Chevron />
        </button>
    );
}

/** Every round: who you got, and how many on your draft list fit the ones still to come. Tapping one shows who fits it. */
export function RoundsSheet({ s, round, own, pick, listed, onShow, onClose }: {
    s: Themed;
    /** The one that's on, counting from 0. Null before the draft. */
    round: number | null;
    /** Where everyone spins for their own: your team, and the pick that's on. Left out to show what's on every team's wheel. */
    own?: { teamId: number; n: number };
    /** Who you drafted in a round, or with a pick when it's your own themes. */
    pick?: (round: number) => Gymnast | undefined;
    /** How many on your draft list fit this theme. Null where a list doesn't matter. */
    listed?: (r: Round) => number | null;
    onShow?: (r: Round) => void;
    onClose: () => void;
}) {
    const rows = s.themes ?? [];
    const by = themesBy(s);
    /** The ones with a place already, and the ones still on a wheel. `at` is the round, or the pick when it's your own. */
    const known: { at: number; row: number }[] = own ? ownRows(s, own.teamId, own.n).map((x) => ({ at: x.n, row: x.row })) : by === 'own' ? [] : by === 'spun' ? (s.themeOrder ?? []).map((row, at) => ({ at, row })) : rows.map((_, i) => ({ at: i, row: i }));
    const left = by === 'set' ? [] : by === 'spun' ? rowsLeft(s, 0) : rows.map((_, i) => i).filter((i) => !known.some((x) => x.row === i));
    const on = own ? own.n : round;
    const line = (r: Round, i: number | null, number?: number) => {
        const past = i !== null && on !== null && i < on;
        const got = i !== null ? pick?.(i) : undefined;
        const mine = past || got ? null : listed?.(r) ?? null;
        const text = got ? `${got.firstName} ${got.lastName}` : mine === null ? null : mine === 0 ? 'None on your list' : `${mine} on your list`;
        const inside = (
            <>
                {(number || known.length > 0) && <span className="rt__n">{number}</span>}
                <span className={r.t ? 'rt__name' : 'rt__name rt__name--any'}>
                    {roundName(r)}
                    {i === on && i !== null && <small>Now</small>}
                </span>
                {text && <span className={`rt__count${mine === 0 ? ' rt__few' : ''}`}>{text}</span>}
            </>
        );
        const look = `rt__row${i !== null && i === on ? ' rt__row--now' : ''}${past ? ' rt__row--past' : ''}`;
        return onShow && !past ? (
            <button type="button" className={look} aria-current={(i !== null && i === on) || undefined} onClick={() => onShow(r)}>
                {inside}
                <Chevron />
            </button>
        ) : (
            <div className={look}>{inside}</div>
        );
    };
    return (
        <FullScreen title={own ? 'Your themes' : by !== 'set' ? 'Themes' : 'Rounds'} name={own ? 'Your themes' : by !== 'set' ? 'Themes' : 'Rounds'} onClose={onClose}>
            {/* With nothing to tap in it, the keyboard still needs a way in to scroll. */}
            <div className="rt__sheet" {...(!onShow && { tabIndex: 0, role: 'group', 'aria-label': 'Themes' })}>
                {known.length > 0 && (
                    <ol className="rt__list">
                        {known.map((x, i) => (
                            <li key={x.at}>{line(rows[x.row] ?? {}, x.at, i + 1)}</li>
                        ))}
                    </ol>
                )}
                {left.length > 0 && (
                    <>
                        {(by === 'spun' || known.length > 0) && <h3>{own ? 'Still on your wheel' : 'Themes left'}</h3>}
                        <ul className="rt__list">
                            {left.map((row) => (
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
export function SeeRounds({ themes, by, size, listed, rule = true }: { themes: Round[]; by: ThemesBy; size: number; listed?: (r: Round) => number | null; rule?: boolean }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            {rule && `${roundsRule(by)} `}
            <button type="button" className="dl-link" onClick={() => setOpen(true)}>
                See the themes
            </button>
            {open && <RoundsSheet s={{ teams: [], order: 'snake', themes: fitRounds(themes, size), themesSpun: by === 'spun', themesOwn: by === 'own', themeOrder: [], phase: 'lobby', rounds: size }} round={null} listed={listed} onClose={() => setOpen(false)} />}
        </>
    );
}

/** Under "Your draft list": whether it has someone for every round. */
export function ListRounds({ league, list }: { league: League; list: Gymnast[] }) {
    const themes = useRounds(league) ?? [];
    const info = useRoundInfo(league.id, true, league.roundThemes);
    const fitting = (r: Round) => (r.t ? list.filter((g) => info?.fits.get(r.t!)?.has(g.id)).length : list.length);
    const own = league.themesOwn;
    const missing = info ? themes.filter((r) => fitting(r) === 0).length : 0;
    return (
        <p className="dls__sub rt-list">
            {!info || list.length === 0 ? (own ? 'You’ll spin for a theme on every turn.' : 'Every round has its own theme.') : missing === 0 ? `Your list has someone for every ${own ? 'theme' : 'round'}.` : `${missing} of the ${themes.length} ${own ? 'themes' : 'rounds'} ${missing === 1 ? 'has' : 'have'} nobody on your list.`}{' '}
            <SeeRounds themes={themes} by={themesBy(league)} size={league.rosterSize} listed={info && list.length > 0 ? fitting : undefined} rule={false} />
        </p>
    );
}
