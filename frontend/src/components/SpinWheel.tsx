import { useLayoutEffect, useMemo, useRef, useState } from 'react';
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
/** Gentle on purpose: it never turns fast, for people who get dizzy from movement. Nothing turns at all with reduced motion on. */
const EASE = 'cubic-bezier(0.3, 0.4, 0.2, 1)';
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

/**
 * Someone else's spin, for everyone in the room and in spec mode. It comes above the page, so it stays away from anyone who has
 * scrolled down, is typing or has reduced motion on: the news on top tells them. `top` is whether the page is still at its top.
 */
export function WatchWheel({ items, kind, show, top }: { items: WheelItem[]; kind: 'schools' | 'gymnasts' | 'themes'; show: SpinShow | null; top: boolean }) {
    const [here, setHere] = useState<{ from: number; on: boolean } | null>(null);
    if (show && here?.from !== show.from) setHere({ from: show.from, on: top && !still() && !document.activeElement?.matches('input, textarea') });
    const open = Boolean(show && here?.from === show.from && here.on);
    const box = useRef<HTMLDivElement>(null);
    // Safari doesn't keep its place when something above goes away, so a page scrolled past the wheel would jump.
    useLayoutEffect(() => {
        const el = box.current;
        if (!open || !el || CSS.supports('overflow-anchor', 'auto')) return;
        let height = 0;
        const look = () => (height = el.getBoundingClientRect().bottom < 0 ? el.offsetHeight : 0);
        window.addEventListener('scroll', look, { passive: true });
        return () => {
            window.removeEventListener('scroll', look);
            if (height > 0) window.scrollBy(0, -height);
        };
    }, [open]);
    if (!open) return null;
    return (
        <div ref={box} className="sw-watch">
            <SpinWheel items={items} kind={kind} show={show} />
        </div>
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
    const wheel = useTurn(won < 0 || !show ? null : 360 * 3 - (won + nudge(show)) * slice, show);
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

/** Times around before it stops, plus the way to wherever she is on it. */
const LAPS = 2;
/** How many names fit around a big wheel and can still be read. */
const MOST = 87;
/** Longer themes would run off the wheel on the left. */
const THEME_SHOWN = 28;

/** The part of a big wheel by the arrow, close enough to read the names as it slows down. */
function CloseWheel({ items, won, show, label }: FaceProps) {
    const R = 470;
    // Names go around in a mixed order that stays put until the next turn. Every school has the same number of places. Hundreds of gymnasts don't fit, so that's some of them.
    const ring = useMemo(() => {
        const mixed = mix(items);
        return items.length > MOST ? mixed.slice(0, MOST) : Array.from({ length: Math.ceil(MOST / 2 / items.length) * items.length }, (_, k) => mixed[k % mixed.length]);
    }, [items]);
    const step = 360 / ring.length;
    let end = won < 0 ? -1 : ring.findIndex((x) => x.id === items[won].id);
    const row = [...ring];
    if (won >= 0 && end < 0) {
        // The winner gets a place on the far side, where nobody sees her come in.
        end = Math.floor(row.length / 2);
        row[end] = items[won];
    }
    const wheel = useTurn(won < 0 || !show ? null : -(LAPS * 360 + (end + nudge(show)) * step), show);
    return (
        <svg viewBox="0 0 328 330" role="img" aria-label={label}>
            <g transform="translate(-166 165)">
                <g ref={wheel} className={`sw__wheel${show?.landed ? ' sw__wheel--landed' : ''}`}>
                    {row.map((x, k) => {
                        return (
                            <g key={k} className={`sw__slice${k % 2 ? ' sw__slice--odd' : ''}${show?.landed && k === end ? ' sw__slice--won' : ''}`}>
                                <path d={slicePath(90 + k * step, step, R)} />
                                <g transform={`rotate(${k * step})`} className="sw__who">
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
