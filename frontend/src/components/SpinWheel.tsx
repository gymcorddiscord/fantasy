import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Gymnast, NcaaTeam } from '../lib/api';
import { schoolLogoSrc } from '../lib/schoolLogo';
import { still, TURN_MS, type SpinShow } from '../lib/wheel';
import { SchoolLogo } from './SchoolLogo';
import '../styles/spin-wheel.css';

export interface WheelItem {
    id: number;
    label: string;
    /** Themes have none. */
    team?: NcaaTeam;
}
export const schoolItem = (t: NcaaTeam): WheelItem => ({ id: t.id, label: t.shortName, team: t });
/** A round's theme, by its row. */
export const themeItem = (row: number, name: string): WheelItem => ({ id: row, label: name });
export const gymnastItem = (g: Gymnast): WheelItem => ({ id: g.id, label: `${g.firstName} ${g.lastName}`, team: g.team });

/** More schools than this and their logos get too small, so only the part by the arrow shows, with names. */
const WHOLE_WHEEL = 16;
const EASE = 'cubic-bezier(0.12, 0.7, 0.12, 1)';
const xy = (deg: number, r: number) => [Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r];
const slicePath = (mid: number, width: number, r: number) => {
    const [x1, y1] = xy(mid - width / 2, r);
    const [x2, y2] = xy(mid + width / 2, r);
    return `M0 0L${x1} ${y1}A${r} ${r} 0 0 1 ${x2} ${y2}Z`;
};
/** Somewhere inside the slice, not always in the middle. The same for everyone, and again if the page is drawn twice. */
const nudge = (show: SpinShow) => (((show.spin.n * 7 + show.spin.schoolId * 13) % 11) / 10 - 0.5) * 0.6;

/** Turns `wheel` by `deg` when a spin starts, and leaves it there. */
function useTurn(deg: number | null, show: SpinShow | null) {
    const wheel = useRef<SVGGElement>(null);
    const from = show?.from;
    useLayoutEffect(() => {
        if (from === undefined || deg === null || !wheel.current) return;
        const run = wheel.current.animate({ transform: ['rotate(0deg)', `rotate(${deg}deg)`] }, { duration: still() ? 1 : TURN_MS, easing: EASE, fill: 'forwards' });
        // Opening another tab and coming back doesn't start it over.
        run.currentTime = still() ? 1 : Math.min(TURN_MS, Date.now() - from);
        return () => run.cancel();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [from]);
    return wheel;
}

/**
 * The wheel of a wheelie draft. `items` is everyone or every school on it; `show` is the spin being played.
 * Without `onSpin` it's someone else's turn, and there's no button.
 */
export function SpinWheel({ items, kind, show, busy, onSpin }: { items: WheelItem[]; kind: 'schools' | 'gymnasts' | 'themes'; show: SpinShow | null; busy?: boolean; onSpin?: () => void }) {
    const whole = kind === 'schools' && items.length <= WHOLE_WHEEL;
    const won = show ? items.findIndex((x) => x.id === (kind === 'gymnasts' ? show.spin.gymnastId : show.spin.schoolId)) : -1;
    const label = `Wheel with ${items.length} ${items.length === 1 ? kind.slice(0, -1) : kind}`;
    const landed = show?.landed && won >= 0 ? items[won] : null;
    const Face = whole ? WholeWheel : CloseWheel;
    if (items.length === 0) return null;
    return (
        <section className="sw" aria-label="Wheel">
            <div className={whole ? 'sw__box' : 'sw__box sw__box--close'}>
                <Face items={items} won={won} show={show} label={label} />
                {onSpin && !(landed && !whole) && (
                    <button type="button" className="sw__spin" aria-label="Spin" disabled={Boolean(show) || busy} onClick={onSpin}>
                        {landed?.team ? <SchoolLogo team={landed.team} size={56} /> : show ? null : 'Spin'}
                    </button>
                )}
                {!onSpin && whole && landed?.team && (
                    <span className="sw__spin sw__spin--quiet">
                        <SchoolLogo team={landed.team} size={56} />
                    </span>
                )}
            </div>
            <p className="sr-only" role="status">
                {landed ? `The wheel landed on ${landed.label}` : ''}
            </p>
        </section>
    );
}

interface FaceProps {
    items: WheelItem[];
    /** Where the winner is in `items`, or -1. */
    won: number;
    show: SpinShow | null;
    label: string;
}

/** Every school, with the arrow on top. */
function WholeWheel({ items, won, show, label }: FaceProps) {
    const R = 150;
    const slice = 360 / items.length;
    const logo = Math.min(48, (2 * Math.PI * 112 * slice) / 360 - 8);
    const wheel = useTurn(won < 0 || !show ? null : 360 * 6 - (won + nudge(show)) * slice, show);
    return (
        <svg viewBox="-160 -168 320 332" role="img" aria-label={label}>
            <g ref={wheel} className={`sw__wheel${show?.landed ? ' sw__wheel--landed' : ''}`}>
                {items.map((x, i) => (
                    <g key={x.id} className={`sw__slice${i % 2 ? ' sw__slice--odd' : ''}${show?.landed && i === won ? ' sw__slice--won' : ''}`}>
                        {items.length === 1 ? <circle r={R} /> : <path d={slicePath(i * slice, slice, R)} />}
                        {x.team?.logoUrl && <image href={schoolLogoSrc(x.team.logoUrl)} x={-logo / 2} y={-112 - logo / 2} width={logo} height={logo} transform={`rotate(${i * slice})`} />}
                        {!x.team?.logoUrl && <text y={-112} textAnchor="middle" transform={`rotate(${i * slice})`} className="sw__name" fontSize={Math.min(11, 110 / x.label.length)}>{x.label}</text>}
                    </g>
                ))}
            </g>
            <circle r={R} className="sw__rim" />
            <path d="M-12 -166H12L0 -140Z" className="sw__pointer" />
        </svg>
    );
}

/** Degrees for each name in the close-up, and how many go by in a spin. All of them fit once around. */
const STEP = 4.1;
const PASS = 66;
const SHOWN = 10;
/** Longer themes would run off the wheel on the left. */
const THEME_SHOWN = 28;

/** The part of a big wheel by the arrow, close enough to read the names as they go by. */
function CloseWheel({ items, won, show, label }: FaceProps) {
    const R = 470;
    // Names go by in a mixed order that stays put until the next turn.
    const strip = useMemo(() => {
        const mixed = mix(items);
        return Array.from({ length: PASS + 2 * SHOWN + 1 }, (_, k) => mixed[k % mixed.length]);
    }, [items]);
    const wheel = useTurn(won < 0 || !show ? null : -(PASS + nudge(show)) * STEP, show);
    const row = [...strip];
    const end = PASS + SHOWN;
    if (won >= 0) {
        // The winner waits where the wheel will stop. Whoever was there takes any place she had close by.
        for (let k = end - SHOWN; k < row.length; k++) if (row[k].id === items[won].id) row[k] = strip[end];
        row[end] = items[won];
    }
    return (
        <svg viewBox="0 0 328 330" role="img" aria-label={label}>
            <g transform="translate(-166 165)">
                <g ref={wheel} className={`sw__wheel${show?.landed ? ' sw__wheel--landed' : ''}`}>
                    {row.map((x, k) => {
                        const i = k - SHOWN;
                        return (
                            <g key={k} className={`sw__slice${k % 2 ? ' sw__slice--odd' : ''}${show?.landed && k === end ? ' sw__slice--won' : ''}`}>
                                <path d={slicePath(90 + i * STEP, STEP, R)} />
                                <g transform={`rotate(${i * STEP})`} className="sw__who">
                                    {x.team?.logoUrl && <image href={schoolLogoSrc(x.team.logoUrl)} x={R - 34} y={-12} width={24} height={24} />}
                                    <text x={x.team ? R - 42 : R - 20} y={5} textAnchor="end">
                                        {x.team || x.label.length <= THEME_SHOWN ? x.label : `${x.label.slice(0, THEME_SHOWN - 1).trimEnd()}…`}
                                    </text>
                                </g>
                            </g>
                        );
                    })}
                </g>
                <circle r={R} className="sw__rim" />
            </g>
            <path d="M326 153V177L302 165Z" className="sw__pointer" />
        </svg>
    );
}

/** Mixed up, but the same every time for the same names, so the wheel doesn't jump when the page is drawn again. */
function mix(items: WheelItem[]): WheelItem[] {
    let seed = items.length * 7919 + 1;
    const next = [...items];
    for (let i = next.length - 1; i > 0; i--) {
        seed = (seed * 48271) % 2147483647;
        const j = seed % (i + 1);
        [next[i], next[j]] = [next[j], next[i]];
    }
    return next;
}

/** A small wheel beside the news, for everyone who isn't spinning. */
export function MiniWheel() {
    return (
        <svg className="sw-mini" width={20} height={20} viewBox="-10 -10 20 20" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <path key={i} d={slicePath(i * 45, 45, 9)} className={i % 2 ? 'sw-mini__odd' : undefined} />
            ))}
            <circle r={9} />
        </svg>
    );
}
