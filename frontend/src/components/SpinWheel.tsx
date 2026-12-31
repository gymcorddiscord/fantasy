import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Gymnast, NcaaTeam } from '../lib/api';
import { SCHOOL_COLORS } from '../lib/schoolColors';
import { schoolLogoSrc } from '../lib/schoolLogo';
import { chosenStill, held, HOLD_MS, LANDED_MS, saveStill, still, pathOf, TURN_MS, type SpinShow } from '../lib/wheel';
import type { Held } from '../lib/useSharedDraft';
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

type Kind = 'schools' | 'gymnasts' | 'themes';
type ItemOf = (id: number) => WheelItem | undefined;
const slicePath = (mid: number, width: number, r: number) => {
    const xy = (deg: number) => `${Math.sin((deg * Math.PI) / 180) * r} ${-Math.cos((deg * Math.PI) / 180) * r}`;
    return `M0 0L${xy(mid - width / 2)}A${r} ${r} 0 0 1 ${xy(mid + width / 2)}Z`;
};

/**
 * The wheel of a wheelie draft. `items` is everyone or every school on it, `itemOf` finds one that went by in a spin, and `show` is the spin being played.
 * Holding the button turns the wheel, and letting go sends it off. How long it was held changes where it stops: see lib/wheel.ts and live_draft_hold() in the database.
 * Without `onHold` it's someone else's turn, and there's no button.
 */
export function SpinWheel({ items, itemOf, kind, show, busy, onHold, onLetGo, onHolding }: {
    items: WheelItem[];
    itemOf: ItemOf;
    kind: Kind;
    show: SpinShow | null;
    busy?: boolean;
    onHold?: () => Promise<Held | null>;
    onLetGo?: (hold: number) => Promise<boolean>;
    /** True from pressing until the wheel is on its way, so the clock can wait. */
    onHolding?: (on: boolean) => void;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const bar = useRef<HTMLElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const middle = useRef<HTMLElement>(null);
    const hint = useId();
    const wheel = useRef<WheelCanvas | null>(null);
    /** 'asking' is pressed, before the database has said what's on the wheel. 'gone' is let go, before it has said where it lands. */
    const [phase, setPhase] = useState<'idle' | 'asking' | 'holding' | 'gone'>('idle');
    const [less, setLess] = useState(still);
    const press = useRef({ on: false, from: 0, pointer: null as number | null, last: -1e4, at: 0 });
    const run = useRef({ onHold, onLetGo, onHolding, phase, busy: Boolean(busy || show) });
    run.current = { onHold, onLetGo, onHolding, phase, busy: Boolean(busy || show) };

    const ring = useMemo(() => mix(items).slice(0, 120), [items]);
    const spun = show?.spin;
    const wonId = !spun ? null : kind === 'gymnasts' ? spun.gymnastId : spun.schoolId;
    const won = wonId == null ? undefined : itemOf(wonId);
    const landed = show?.landed ? won : undefined;

    useLayoutEffect(() => {
        const w = new WheelCanvas(canvas.current!, () => {
            const hub = button.current ?? middle.current;
            return hub ? hub.offsetLeft + hub.offsetWidth : 0;
        });
        wheel.current = w;
        return () => {
            w.stop();
            wheel.current = null;
        };
    }, []);
    // Before the button is pressed, and again once a spin is over.
    const quiet = !show && phase === 'idle';
    useLayoutEffect(() => {
        if (quiet) wheel.current?.rest(ring);
    }, [ring, quiet]);
    useLayoutEffect(() => {
        if (!show || !won) return;
        // Someone who has gone from the page's list since then still has a place, so nothing moves up.
        const by = (show.spin.ring?.length ? show.spin.ring : show.spin.options).map((id) => itemOf(id) ?? { id, label: '' });
        const all = by.some((x) => x.id === won.id) ? by : [...mix(items).filter((x) => x.id !== won.id).slice(0, 119), won];
        wheel.current?.spin(all, all.findIndex((x) => x.id === won.id), show);
        setPhase('idle');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [show?.from, won?.id]);
    useEffect(() => {
        if (show || phase === 'idle') run.current.onHolding?.(false);
    }, [show, phase]);
    useEffect(() => () => run.current.onHolding?.(false), []);

    // A page that slept, or a slow connection, can hear about the spin when it's long over. Then there's nothing to play, and the button has to work again.
    useEffect(() => {
        if (phase !== 'gone' || show) return;
        const id = window.setTimeout(() => {
            press.current.at++;
            reset();
        }, 15_000);
        return () => window.clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase, show]);
    // The button goes away once a school is picked. Anyone on it with a keyboard goes on at the top, which says what they spun.
    useLayoutEffect(() => {
        const at = button.current;
        return () => {
            if (at && document.activeElement === at) requestAnimationFrame(() => document.activeElement === document.body && document.querySelector<HTMLElement>('.ld-top')?.focus({ preventScroll: true }));
        };
    }, []);

    async function start() {
        const { onHold: ask, phase: now, busy: wait } = run.current;
        if (!ask || wait || now !== 'idle') return;
        const mine = ++press.current.at;
        press.current.on = true;
        setPhase('asking');
        run.current.phase = 'asking';
        run.current.onHolding?.(true);
        const got = await ask().catch(() => null);
        if (press.current.at !== mine || !wheel.current) return;
        if (!got) return reset();
        // The same press from before a refresh. It has been turning all this time.
        if (got.ago > 25_000) return release(HOLD_MS);
        press.current.from = performance.now();
        wheel.current.hold(got.ring.map((id) => itemOf(id) ?? { id, label: '' }), press.current.from);
        setPhase('holding');
        run.current.phase = 'holding';
        // Already let go: a quick tap.
        if (!press.current.on) release(0);
    }
    function reset() {
        press.current.on = false;
        setPhase('idle');
        run.current.phase = 'idle';
    }
    async function release(ms: number) {
        press.current.on = false;
        setPhase('gone');
        run.current.phase = 'gone';
        wheel.current?.free(ms);
        const mine = press.current.at;
        const ok = await run.current.onLetGo?.(ms).catch(() => false);
        if (!ok && press.current.at === mine) reset();
    }
    function end() {
        if (!press.current.on) return;
        press.current.on = false;
        if (run.current.phase === 'holding') release(Math.min(HOLD_MS, performance.now() - press.current.from));
    }
    const handlers = useRef({ start, end });
    handlers.current = { start, end };
    // It lets go by itself after 8 seconds, and when they leave the page.
    useEffect(() => {
        if (phase !== 'holding') return;
        const id = window.setTimeout(() => handlers.current.end(), Math.max(0, press.current.from + HOLD_MS - performance.now()));
        if (bar.current) bar.current.style.setProperty('--hold', `${HOLD_MS}ms`);
        return () => window.clearTimeout(id);
    }, [phase]);
    useEffect(() => {
        const away = () => document.hidden && handlers.current.end();
        document.addEventListener('visibilitychange', away);
        return () => document.removeEventListener('visibilitychange', away);
    }, []);

    const state = show ? (landed ? 'landed' : 'turning') : phase;
    return (
        <section className="sw" aria-label="Wheel" data-state={state} hidden={items.length === 0 && !show}>
            <div className="sw__box">
                <canvas ref={canvas} role="img" aria-label={`Wheel with ${items.length} ${items.length === 1 ? kind.slice(0, -1) : kind}`} />
                {/* The middle of the wheel. On someone else's turn it's there without anything to press, so the names never move over. */}
                {onHold ? (
                    <button
                        ref={button}
                        type="button"
                        aria-describedby={hint}
                        className={`sw__spin${phase === 'holding' ? ' sw__spin--held' : ''}`}
                        aria-disabled={Boolean(busy && phase === 'idle') || state === 'turning' || state === 'landed' || state === 'gone' || undefined}
                        onPointerDown={(e) => {
                            if (e.button || press.current.pointer !== null) return;
                            press.current.pointer = e.pointerId;
                            // A finger that slides off the button still holds it.
                            try {
                                e.currentTarget.setPointerCapture(e.pointerId);
                            } catch {
                                // Then sliding off lets go.
                            }
                            void start();
                        }}
                        onPointerUp={(e) => up(e.pointerId, e.timeStamp)}
                        onPointerCancel={(e) => up(e.pointerId, e.timeStamp)}
                        onLostPointerCapture={(e) => up(e.pointerId, e.timeStamp)}
                        onContextMenu={(e) => e.preventDefault()}
                        onKeyDown={(e) => {
                            if (e.key !== ' ' && e.key !== 'Enter') return;
                            e.preventDefault();
                            if (!e.repeat) void start();
                        }}
                        onKeyUp={(e) => {
                            if (e.key !== ' ' && e.key !== 'Enter') return;
                            e.preventDefault();
                            end();
                        }}
                        onBlur={end}
                        // A screen reader only sends a click: that's a quick tap.
                        onClick={(e) => {
                            if (e.timeStamp - press.current.last < 700) return;
                            void start();
                            press.current.on = false;
                        }}
                    >
                        <i ref={bar} aria-hidden="true" />
                        {/* Once it stops, the name lit up beside it says enough. A button still needs a name for screen readers. */}
                        <span className={landed ? 'sr-only' : undefined}>{state === 'holding' || state === 'asking' ? 'Let go to spin' : state === 'idle' ? 'Hold to spin' : landed ? 'Landed' : 'Spinning'}</span>
                    </button>
                ) : (
                    <i ref={middle} className="sw__hub" aria-hidden="true" />
                )}
            </div>
            <label className="sw__less">
                <input
                    type="checkbox"
                    checked={less}
                    onChange={(e) => {
                        saveStill(e.target.checked);
                        setLess(e.target.checked);
                        if (e.target.checked) wheel.current?.settle();
                    }}
                />
                Less motion
            </label>
            {onHold && (
                <p className="sw__say" id={hint}>
                    {/* Empty once it turns, and it keeps its space so nothing below it moves. */}
                    {state === 'landed' || state === 'turning' || state === 'gone'
                        ? ''
                        : state === 'holding' && less
                          ? 'The wheel won’t move, but your timing counts.'
                          : state === 'holding'
                            ? 'It speeds up as you hold. At 8 seconds it lets go.'
                            : 'Your timing picks a spot. Then luck can move it.'}
                </p>
            )}
            <p className="sr-only" role="status">
                {landed ? `The wheel landed on ${landed.label}.` : ''}
            </p>
        </section>
    );

    function up(pointer: number, time: number) {
        if (pointer !== press.current.pointer) return;
        press.current.pointer = null;
        press.current.last = time;
        end();
    }
}

/**
 * Someone else's spin, for everyone in the room and in spec mode. It comes above the page, so it stays away from anyone who has
 * scrolled down, is typing or whose device asks for less motion: the news on top tells them. `top` is whether the page is still at its top.
 */
export function WatchWheel({ items, itemOf, kind, show, top }: { items: WheelItem[]; itemOf: ItemOf; kind: Kind; show: SpinShow | null; top: boolean }) {
    const [here, setHere] = useState<{ from: number; on: boolean } | null>(null);
    if (show && here?.from !== show.from) setHere({ from: show.from, on: top && (chosenStill() || !still()) && !document.activeElement?.matches('input, textarea') });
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
            <SpinWheel items={items} itemOf={itemOf} kind={kind} show={show} />
        </div>
    );
}

/** The wheel's drawing, in its own units. It never changes size or place: only the names go by, so nobody gets dizzy. */
const W = 360;
const H = 336;
/** Where the rim meets the arrow, and the wheel's radius. */
const EDGE = 326;
/** Names above and below the arrow. */
const SPAN = 7;
/** One name and logo, drawn once and then only moved. */
const NAME_W = 268;
const NAME_H = 34;
const STEP = (2 * Math.PI) / 61;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const soft = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mixed = (a: number, b: number, t: number) => a + (b - a) * t;
/** A spin from 0 to 1. It leaves at the speed it had (v), gets a gentle push, then slows down for a long time. */
const A = 0.27;
const B = (1 - A) / 3;
const ease = (u: number, v: number) => (u < A ? v * u + ((1 - v) * u * u) / 2 / A : ((1 + v) * A) / 2 + B * (1 - (1 - (u - A) / (1 - A)) ** 3)) / (((1 + v) * A) / 2 + B);

class WheelCanvas {
    private ring: WheelItem[] = [];
    /** Who is at a place, by their spot in the ring. */
    private at = (i: number) => mod(i, this.ring.length);
    private pos = 0;
    private mode: 'rest' | 'hold' | 'free' | 'turn' | 'landed' = 'rest';
    private from = 0;
    private run = { from: 0, by: 0, v: 0, to: 0, held: 0 };
    private less = false;
    private rim = 0;
    /** Seconds since it landed. */
    private done = -1;
    private flick = 0;
    /** How long a frame takes on this device (ms). A slow one gets a lighter blur. */
    private lag = 16;
    private last = 0;
    private frame = 0;
    private col: Record<string, string> = {};
    private names = new Map<string, HTMLCanvasElement>();
    private logos = new Map<string, HTMLImageElement>();
    private bits: { x: number; y: number; v: number; a: number; s: number; c: string; w: number }[] = [];
    private cx: CanvasRenderingContext2D | null;
    private size: ResizeObserver;
    private look: MutationObserver;

    constructor(private cv: HTMLCanvasElement, /** Where the button in the middle ends, in pixels from the left. Names stay clear of it. */ private hub: () => number) {
        this.cx = cv.getContext('2d');
        this.colors();
        this.size = new ResizeObserver(() => this.paint());
        this.size.observe(cv);
        this.look = new MutationObserver(() => {
            this.colors();
            this.paint();
        });
        this.look.observe(document.documentElement, { attributeFilter: ['data-theme'] });
        document.fonts?.ready.then(() => {
            this.names.clear();
            this.paint();
        });
    }
    stop() {
        cancelAnimationFrame(this.frame);
        this.size.disconnect();
        this.look.disconnect();
    }
    rest(ring: WheelItem[]) {
        this.around(ring);
        this.pos = 0;
        this.rim = 0;
        this.done = -1;
        this.flick = 0;
        this.go('rest', 0);
        this.paint();
    }
    /** In order, again and again. */
    private around(ring: WheelItem[]) {
        this.ring = ring;
        this.at = (i) => mod(i, ring.length);
    }
    hold(ring: WheelItem[], from: number) {
        this.around(ring);
        this.pos = 0;
        this.done = -1;
        this.less = still();
        this.go('hold', from);
    }
    /** "Less motion" was ticked while it was turning: it stops at once. */
    settle() {
        this.less = true;
        if (this.mode === 'turn') this.land();
        else if (this.mode === 'landed') this.done = 9;
        this.flick = 0;
        this.paint();
    }
    /** Let go, and still turning at the same speed until the database has said where it stops. */
    free(ms: number) {
        if (!this.less) this.pos = held(ms);
        this.run.held = ms;
        this.go('free', performance.now());
    }
    spin(ring: WheelItem[], winner: number, show: SpinShow) {
        const { hold } = show.spin;
        const mine = this.mode === 'free' && !this.less;
        this.less = still();
        this.ring = ring;
        const { to, at } = pathOf(ring.length, winner, hold ?? 0);
        this.at = at;
        const from = mine ? this.pos : held(hold ?? 0);
        // Not always in the middle of a place. The same for everyone.
        const by = to + ((((show.spin.n * 7 + show.spin.schoolId * 13) % 11) / 10 - 0.5) * 0.6) - from;
        const c = ((4.6 + (0.8 * (hold ?? 0)) / 1000) * TURN_MS) / 1000 / by;
        this.run = { from, by, v: (c * (A / 2 + B)) / (1 - (c * A) / 2), to, held: hold ?? 0 };
        this.rim = Math.max(this.rim, 0.01);
        this.done = -1;
        this.go('turn', performance.now() - (Date.now() - show.from));
        if (this.less) this.land();
    }
    private go(mode: WheelCanvas['mode'], from: number) {
        this.mode = mode;
        this.from = from;
        cancelAnimationFrame(this.frame);
        this.last = performance.now();
        if (mode !== 'rest') this.frame = requestAnimationFrame(this.tick);
    }
    private land() {
        const team = this.ring[this.at(this.run.to)]?.team;
        const [main, second] = (team && SCHOOL_COLORS[team.slug]) || [this.col.action, this.col.ink];
        const any = (n: number) => Math.random() * n;
        this.pos = this.run.from + this.run.by;
        this.rim = 1;
        this.mode = 'landed';
        this.from = performance.now();
        this.done = this.less ? 9 : 0;
        this.bits = this.less ? [] : Array.from({ length: 24 }, (_, i) => ({ x: 10 + any(330), y: -10 + any(190), v: 26 + any(18), a: any(6.28), s: any(1.7) - 0.8, c: [main, second, this.col.ink][i % 3], w: any(0.4) }));
        this.paint();
    }
    private tick = (now: number) => {
        const t = Math.max(0, now - this.from);
        const dt = Math.max(1, Math.min(100, now - this.last));
        const was = this.pos;
        this.last = now;
        this.lag = mixed(this.lag, dt, 0.08);
        if (this.mode === 'hold') {
            if (!this.less) this.pos = held(Math.min(HOLD_MS, t));
            this.rim = this.less ? 0 : clamp(t / 3000) * 0.8;
        } else if (this.mode === 'free') {
            // At most ten seconds: without a connection it stops by itself.
            if (this.less || t > 10_000) return;
            this.pos += ((4.6 + (0.8 * this.run.held) / 1000) * dt) / 1000;
        } else if (this.mode === 'turn') {
            const u = Math.min(1, t / TURN_MS);
            if (u >= 1) {
                this.land();
            } else {
                this.pos = this.run.from + this.run.by * ease(u, this.run.v);
                this.rim = Math.max(this.rim, soft(t / 300));
            }
        } else if (this.mode === 'landed') {
            this.done = this.less ? 9 : t / 1000;
            this.flick *= 0.85;
            if (this.done * 1000 > LANDED_MS) return this.paint();
        } else return;
        if (this.mode !== 'landed') this.nudge(was, dt);
        this.paint(((this.pos - was) / dt) * 1000);
        this.frame = requestAnimationFrame(this.tick);
    };
    /** Once it's slow, each peg pushes the arrow a little. */
    private nudge(was: number, dt: number) {
        const at = mod(this.pos + 0.5, 1);
        this.flick *= 0.9 ** (dt / 16);
        if (((this.pos - was) / dt) * 1000 < 9 && this.pos > was && at > 0.8) this.flick = Math.min(this.flick, -((at - 0.8) / 0.2) * 0.2);
    }
    private colors() {
        const css = getComputedStyle(document.documentElement);
        for (const [k, v] of Object.entries({ card: '--bg-1', odd: '--bg-2', line: '--border-subtle', rim: '--border-default', ink: '--text-primary', action: '--action', page: '--bg-0' })) this.col[k] = css.getPropertyValue(v).trim() || '#888';
        this.names.clear();
    }
    private logo(team: NcaaTeam): HTMLImageElement | null {
        if (!team.logoUrl) return null;
        let img = this.logos.get(team.logoUrl);
        if (!img) {
            img = new Image();
            img.onload = () => {
                this.names.clear();
                this.paint();
            };
            img.src = schoolLogoSrc(team.logoUrl);
            this.logos.set(team.logoUrl, img);
        }
        return img.complete && img.naturalWidth ? img : null;
    }
    /** A name with its logo, ending at the right. */
    private name(x: WheelItem, k: number, won: boolean): HTMLCanvasElement {
        const key = `${x.id}:${won}`;
        const had = this.names.get(key);
        if (had) return had;
        const c = document.createElement('canvas');
        c.width = Math.ceil(NAME_W * k);
        c.height = Math.ceil(NAME_H * k);
        const cx = c.getContext('2d')!;
        cx.scale(k, k);
        const logo = x.team && this.logo(x.team);
        if (logo) cx.drawImage(logo, NAME_W - 28, NAME_H / 2 - 13, 26, 26);
        const font = (px: number) => (cx.font = `${won ? 700 : 400} ${px}px ${getComputedStyle(document.body).fontFamily}`);
        cx.textAlign = 'right';
        cx.textBaseline = 'middle';
        const right = x.team ? NAME_W - 38 : NAME_W - 10;
        let text = x.label;
        const room = right - Math.max(28, this.clear);
        // A long name gets a little smaller first, and is only cut if that isn't enough.
        let px = 15;
        font(px);
        while (px > 12 && cx.measureText(text).width > room) font(--px);
        while (text.length > 4 && cx.measureText(text).width > room) text = `${text.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
        if (won) {
            cx.lineWidth = 4;
            cx.lineJoin = 'round';
            cx.strokeStyle = '#000b';
            cx.strokeText(text, right, NAME_H / 2 + 1);
        }
        cx.fillStyle = won ? '#fff' : this.col.ink;
        cx.fillText(text, right, NAME_H / 2 + 1);
        this.names.set(key, c);
        return c;
    }
    private scale = 0;
    /** Where names have to end on the left, in a name's own units. */
    private clear = 0;
    /** `speed` is in places a second. */
    private paint(speed = 0) {
        const { cv, cx, col, ring, pos, done, rim } = this;
        const width = cv.clientWidth;
        if (!cx || !width || ring.length === 0) return;
        const sharp = Math.min(2.5, window.devicePixelRatio || 1);
        const w = Math.round(width * sharp);
        const h = Math.round((w * H) / W);
        if (cv.width !== w || cv.height !== h) {
            cv.width = w;
            cv.height = h;
        }
        const k = w / W;
        if (k !== this.scale) {
            this.scale = k;
            this.names.clear();
        }
        const clear = (this.hub() * W) / width + 6 - (EDGE - 12 - NAME_W);
        if (clear !== this.clear) {
            this.clear = clear;
            this.names.clear();
        }
        const mid = Math.round(pos);
        const over = done >= 0;
        const fade = soft(done * 1.5);
        // When it's fast, names and colors are drawn as a soft blur in the direction they move. They stay in view, and nothing flickers.
        const fast = soft((speed - 10) / 16);
        const calm = 1 - 0.6 * fast;
        const copies = 1 + Math.round((this.lag > 21 ? 2 : 4) * fast);
        const step = ((speed / 60) * 1.5) / copies;
        const share = copies === 1 ? 1 : 1.5 / copies;
        const at = (i: number) => ring[this.at(i)];
        const main = (x: WheelItem) => (x.team ? SCHOOL_COLORS[x.team.slug]?.[0] ?? col.rim : col.rim);
        const wedge = (a: number, r: number) => {
            cx.beginPath();
            cx.arc(0, 0, EDGE, a - STEP / 2, a + STEP / 2);
            cx.arc(0, 0, r, a + STEP / 2, a - STEP / 2, true);
            cx.closePath();
        };
        cx.setTransform(k, 0, 0, k, 0, 0);
        cx.globalAlpha = 1;
        cx.clearRect(0, 0, W, H);
        cx.save();
        cx.translate(0, H / 2);
        for (let i = mid - SPAN; i <= mid + SPAN; i++) {
            const a = (i - pos) * STEP;
            const x = at(i);
            wedge(a, 0);
            cx.fillStyle = col.card;
            cx.fill();
            cx.globalAlpha = calm;
            if (i & 1) {
                cx.fillStyle = col.odd;
                cx.fill();
            }
            cx.strokeStyle = col.line;
            cx.lineWidth = 1;
            cx.stroke();
            if (over && i === mid) {
                cx.globalAlpha = fade;
                cx.fillStyle = (x.team && SCHOOL_COLORS[x.team.slug]?.[0]) || col.action;
                cx.fill();
            } else if (rim > 0) {
                for (let c = 0; c < copies; c++) {
                    wedge(a + c * step * STEP, EDGE - 9);
                    cx.globalAlpha = rim * share * (over ? mixed(1, 0.45, fade) : 1);
                    cx.fillStyle = main(x);
                    cx.fill();
                }
            }
            cx.globalAlpha = 1;
        }
        const put = (x: WheelItem, a: number, won: boolean, alpha: number) => {
            cx.save();
            cx.rotate(a);
            cx.globalAlpha = alpha;
            cx.drawImage(this.name(x, k, won), EDGE - 12 - NAME_W, -NAME_H / 2, NAME_W, NAME_H);
            cx.restore();
        };
        for (let c = 0; c < copies; c++) {
            for (let i = mid - SPAN; i <= mid + SPAN; i++) {
                const won = over && i === mid;
                const a = (i - pos + c * step) * STEP;
                put(at(i), a, false, won ? 1 - fade : share * (over ? mixed(1, 0.35, fade) : 1));
                if (won) put(at(i), a, true, fade);
            }
        }
        cx.beginPath();
        cx.arc(0, 0, EDGE, 0, 7);
        cx.strokeStyle = col.rim;
        cx.lineWidth = 3;
        cx.stroke();
        cx.fillStyle = col.ink;
        for (let i = mid - SPAN + 1; i < mid + SPAN; i++) {
            const a = (i + 0.5 - pos) * STEP;
            cx.globalAlpha = 0.55 * calm;
            cx.beginPath();
            cx.arc(Math.cos(a) * EDGE, Math.sin(a) * EDGE, 2.4, 0, 7);
            cx.fill();
        }
        cx.restore();
        // It fades out at the top, the bottom and the left.
        cx.globalAlpha = 1;
        cx.globalCompositeOperation = 'destination-out';
        for (const [x0, y0, x1, y1] of [[0, 0, 0, 44], [0, H, 0, H - 44], [0, 0, 120, 0]]) {
            const g = cx.createLinearGradient(x0, y0, x1, y1);
            g.addColorStop(0, '#000');
            g.addColorStop(1, '#0000');
            cx.fillStyle = g;
            cx.fillRect(0, 0, W, H);
        }
        cx.globalCompositeOperation = 'source-over';
        if (over && !this.less) {
            // It falls behind whoever won.
            cx.save();
            const a = (mid - pos) * STEP;
            cx.beginPath();
            cx.rect(0, 0, W, H);
            cx.moveTo(0, H / 2);
            cx.arc(0, H / 2, EDGE, a - STEP / 2, a + STEP / 2);
            cx.closePath();
            cx.clip('evenodd');
            this.confetti(done);
            cx.restore();
        }
        cx.save();
        cx.translate(EDGE + 26, H / 2);
        cx.rotate(this.flick);
        cx.beginPath();
        cx.moveTo(2, -13);
        cx.lineTo(2, 13);
        cx.lineTo(-25, 0);
        cx.closePath();
        cx.fillStyle = col.ink;
        cx.strokeStyle = col.page;
        cx.lineWidth = 2;
        cx.stroke();
        cx.fill();
        cx.restore();
    }
    /** A little of it floats down, slowly. */
    private confetti(done: number) {
        const cx = this.cx!;
        for (const p of this.bits) {
            const t = done - p.w;
            if (t < 0) continue;
            const y = p.y + p.v * t;
            cx.save();
            cx.translate(p.x + Math.sin(t * 0.9 + p.a) * 7, y);
            cx.rotate(p.a + p.s * t);
            cx.globalAlpha = soft(t / 0.6) * soft((LANDED_MS / 1000 - done) / 0.9) * soft((H - y) / 50) * 0.9;
            cx.fillStyle = p.c;
            cx.fillRect(-4.5, -3, 9, 6);
            cx.restore();
        }
        cx.globalAlpha = 1;
    }
}
const mod = (k: number, n: number) => ((k % n) + n) % n;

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
        <svg className={still() ? 'sw-mini sw-mini--still' : 'sw-mini'} width={20} height={20} viewBox="-10 -10 20 20" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <path key={i} d={slicePath(i * 45, 45, 9)} className={i % 2 ? 'sw-mini__odd' : undefined} />
            ))}
            <circle r={9} />
        </svg>
    );
}
