import { useEffect, useRef, useState } from 'react';
import { refreshAll } from '../lib/refresh';
import { useToast } from './Toast';
import '../styles/pull-to-refresh.css';

/** How far down the page can be pulled, how far counts as a refresh, and where it waits while loading. */
const MAX = 132;
const ENOUGH = 64;
const WAITING = 56;
/** Smaller moves than this could still turn into a scroll or a sideways swipe. */
const UNDECIDED = 4;
/** Long enough to see that something happened when the answer comes right away. */
const SHOW_AT_LEAST_MS = 600;

const RING = 2 * Math.PI * 10;

/** Pop-ups, tours, open menus, and picking a gymnast in a live draft: a swipe there means something else. */
const BUSY = '[role="dialog"], dialog[open], .gds-dialog-backdrop, .gymnast-modal-backdrop, .tour, [role="menu"], .gds-dropdown__menu, .ld-pickbar';
/** Things that are dragged or have their own use for a swipe. */
const OWN_SWIPE = '.dls__grip, .lu-drag, [draggable="true"], input[type="range"], textarea, select';

/** The page follows the finger less and less the further it goes. */
const follow = (finger: number) => MAX * (1 - Math.exp(-Math.max(0, finger) / 170));

function canStart(target: EventTarget | null): boolean {
    if (window.scrollY > 0 || (window.visualViewport?.scale ?? 1) > 1.01) return false;
    if (!(target instanceof Element) || target.closest(OWN_SWIPE) || document.querySelector(BUSY)) return false;
    // Inside a list with its own scrolling, a swipe scrolls the list back up first.
    for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) if (el.scrollTop > 0) return false;
    return true;
}

/**
 * Swipe down at the top of any page to load it again. The page and a ring follow
 * the finger; the ring closes when letting go will refresh. The browser's own
 * version is off (html in index.css): it reloads the whole site, and there is
 * none when the site is opened from an iPhone's home screen.
 */
export function PullToRefresh() {
    const toast = useToast();
    const toastRef = useRef(toast);
    toastRef.current = toast;
    const spot = useRef<HTMLDivElement>(null);
    const [refreshing, setRefreshing] = useState(false);

    useEffect(() => {
        const el = spot.current!;
        const arc = el.querySelector<SVGCircleElement>('.ptr__arc')!;
        let start: { x: number; y: number; id: number } | null = null;
        let pulling = false;
        let busy = false;
        let moved: HTMLElement[] = [];
        let gone = false;
        let pulled = 0;
        let frame = 0;
        let resting = 0;

        // Styles go straight on the elements: the page behind can be a long table, so nothing redraws while the finger moves.
        function place(px: number) {
            const part = Math.min(1, px / ENOUGH);
            for (const m of moved) m.style.transform = px ? `translateY(${px}px)` : '';
            el.style.transform = `translate(-50%, ${px / 2 - 14}px) scale(${0.5 + part / 2})`;
            el.style.opacity = String(Math.min(1, part * 1.5));
            arc.style.strokeDashoffset = String(RING * (1 - part));
            arc.style.transform = `rotate(${part * 180 - 90}deg)`;
            el.dataset.ready = String(px >= ENOUGH);
        }

        function begin() {
            window.clearTimeout(resting);
            finish();
            pulling = true;
            // Not the message shown while a page loads: it's fixed to the middle of the screen.
            moved = Array.from(document.querySelectorAll<HTMLElement>('.app-shell > main, .app-shell > .outage, .app-shell > .site-footer'));
            const header = document.querySelector('.gds-app-header-shell, .gds-app-header');
            el.style.top = `${Math.max(0, header?.getBoundingClientRect().bottom ?? 0) + window.scrollY}px`;
            el.hidden = false;
        }

        /** Glides to a spot, then calls `then`. */
        function glide(px: number, then?: () => void) {
            cancelAnimationFrame(frame);
            for (const m of [...moved, el]) m.classList.add('ptr-glide');
            place(px);
            window.clearTimeout(resting);
            resting = window.setTimeout(() => {
                for (const m of [...moved, el]) m.classList.remove('ptr-glide');
                then?.();
            }, 300);
        }

        function finish() {
            for (const m of [...moved, el]) m.classList.remove('ptr-glide');
            for (const m of moved) m.style.transform = '';
            moved = [];
            el.hidden = true;
        }

        async function refresh() {
            busy = true;
            setRefreshing(true);
            glide(WAITING);
            const [result] = await Promise.allSettled([refreshAll(), new Promise((r) => window.setTimeout(r, SHOW_AT_LEAST_MS))]);
            if (gone) return;
            if (result.status === 'rejected') toastRef.current("Couldn't refresh. Check your connection and try again.", 'warning');
            busy = false;
            setRefreshing(false);
            glide(0, finish);
        }

        let touched: EventTarget | null = null;
        function letGo() {
            touched?.removeEventListener('touchmove', onMove as EventListener);
            touched?.removeEventListener('touchend', onEnd as EventListener);
            touched?.removeEventListener('touchcancel', onCancel);
            touched = null;
        }

        function onStart(e: TouchEvent) {
            if (e.touches.length > 1) return onCancel();
            start = null;
            if (busy || !canStart(e.target)) return;
            const t = e.touches[0];
            start = { x: t.clientX, y: t.clientY, id: t.identifier };
            // Listen on what was touched: if the page swaps it out mid-swipe, its events no longer reach the document.
            letGo();
            touched = e.target;
            touched!.addEventListener('touchmove', onMove as EventListener, { passive: false });
            touched!.addEventListener('touchend', onEnd as EventListener);
            touched!.addEventListener('touchcancel', onCancel);
        }

        function onMove(e: TouchEvent) {
            const t = start && Array.from(e.touches).find((x) => x.identifier === start!.id);
            if (!start || !t) return;
            const down = t.clientY - start.y;
            if (!pulling) {
                const across = Math.abs(t.clientX - start.x);
                if (Math.max(Math.abs(down), across) < UNDECIDED) return;
                // Up or sideways is somebody scrolling.
                if (down <= across || !e.cancelable || window.scrollY > 0) {
                    start = null;
                    return;
                }
                begin();
            }
            if (e.cancelable) e.preventDefault();
            pulled = follow(down);
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => place(pulled));
        }

        function onEnd(e: TouchEvent) {
            if (!start || Array.from(e.touches).some((x) => x.identifier === start!.id)) return;
            start = null;
            letGo();
            if (!pulling) return;
            pulling = false;
            if (pulled >= ENOUGH) void refresh();
            else glide(0, finish);
        }

        function onCancel() {
            start = null;
            letGo();
            if (!pulling) return;
            pulling = false;
            glide(0, finish);
        }

        // The browser has to know before the finger lands that a swipe may be stopped from scrolling.
        // That slows scrolling down a little, so only at the top of the page.
        const mayStop = () => {};
        let listening = false;
        function atTop() {
            const top = window.scrollY <= 0;
            if (top === listening) return;
            listening = top;
            if (top) document.addEventListener('touchmove', mayStop, { passive: false });
            else document.removeEventListener('touchmove', mayStop);
        }
        atTop();
        window.addEventListener('scroll', atTop, { passive: true });
        document.addEventListener('touchstart', onStart, { passive: true });
        return () => {
            gone = true;
            window.removeEventListener('scroll', atTop);
            document.removeEventListener('touchstart', onStart);
            document.removeEventListener('touchmove', mayStop);
            letGo();
            window.clearTimeout(resting);
            cancelAnimationFrame(frame);
            finish();
        };
    }, []);

    return (
        <>
            <div ref={spot} className={`ptr${refreshing ? ' ptr--on' : ''}`} aria-hidden="true" hidden>
                <svg width="28" height="28" viewBox="0 0 28 28">
                    <circle className="ptr__track" cx="14" cy="14" r="10" />
                    <circle className="ptr__arc" cx="14" cy="14" r="10" strokeDasharray={RING} strokeDashoffset={RING} />
                </svg>
            </div>
            <span className="sr-only" role="status">{refreshing ? 'Refreshing' : ''}</span>
        </>
    );
}
