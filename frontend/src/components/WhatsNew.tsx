import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { useAuth } from '../lib/AuthContext';
import { useCalmOpen } from '../lib/calmOpen';
import { deadlinePending } from '../lib/draftDeadline';
import { LEAGUE_ICON_COMPONENTS } from '../lib/leagueIcons';
import { TEAM_COLOR_SWATCHES } from '../lib/teamColors';
import { markNewsSeen, NEWS, newsPending, type NewsSection } from '../lib/whatsNew';
import '../styles/whats-new.css';

const hex = (label: string) => TEAM_COLOR_SWATCHES.find((s) => s.label === label)!.hex;
const day = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(date));

interface Props<Place> {
    title?: string;
    news: { date: string; sections: NewsSection<Place>[] };
    onClose: () => void;
    onUpdates: () => void;
    /** Goes to an item's page to point at it. Gets how far down the list was, for when it comes back. */
    onShow?: (place: Place, scroll: number) => void;
    /** Whether there's a page to go to right now. */
    canShow?: (place: Place) => boolean;
    startAt?: number;
    /** Given, “Got it” waits until the last item has been on screen. The parent keeps `read`, so coming back doesn’t start over. */
    onRead?: () => void;
    read?: boolean;
}

export function WhatsNewDialog<Place = never>({ title = 'What’s new', news, onClose, onUpdates, onShow, canShow, startAt = 0, onRead, read = !onRead }: Props<Place>) {
    const box = useRef<HTMLDivElement>(null);
    // Keep the keyboard and screen readers in the pop-up while it's open.
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const page = document.getElementById('root');
        page?.setAttribute('inert', '');
        // So the arrow keys can scroll it.
        const body = box.current?.querySelector('.gds-dialog__body');
        body?.setAttribute('tabindex', '0');
        body?.scrollTo(0, startAt);
        // Start on the pop-up itself. Starting on the X would draw a circle around it.
        const panel = box.current?.querySelector<HTMLElement>('.gds-dialog');
        panel?.setAttribute('tabindex', '-1');
        panel?.focus({ preventScroll: true });
        return () => {
            page?.removeAttribute('inert');
            opener?.focus({ preventScroll: true });
        };
    }, []);
    // The same as the rules before joining a league (JoinLeague.tsx).
    useEffect(() => {
        const body = box.current?.querySelector('.gds-dialog__body');
        const last = body?.querySelector('.news__section:last-child li:last-child');
        if (read || !body || !last) return;
        // Nothing to scroll on a tall screen.
        if (body.scrollHeight - body.clientHeight <= 1) return onRead?.();
        let settled: number | undefined;
        // The wait keeps a second tap on "Keep reading" from closing it.
        const watch = new IntersectionObserver(([e]) => {
            window.clearTimeout(settled);
            if (e.intersectionRatio > 0.95) settled = window.setTimeout(() => onRead?.(), 400);
        }, { root: body, threshold: [0, 0.96] });
        watch.observe(last);
        return () => {
            watch.disconnect();
            window.clearTimeout(settled);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [read]);
    function readOn() {
        const body = box.current?.querySelector('.gds-dialog__body');
        body?.scrollBy({ top: body.clientHeight * 0.8, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    return createPortal(
        <div className="news" ref={box}>
            <Dialog
                open
                size="lg"
                title={title}
                onClose={onClose}
                actions={
                    <>
                        <button type="button" className="news__all" onClick={onUpdates}>
                            See all updates
                        </button>
                        {read ? (
                            <Button onClick={onClose}>Got it</Button>
                        ) : (
                            <Button variant="secondary" onClick={readOn}>
                                Keep reading ↓
                            </Button>
                        )}
                    </>
                }
            >
                <p className="news__date">{day(news.date)}</p>
                {news.sections.map((s) => (
                    <section key={s.title} className="news__section">
                        <h4>{s.title}</h4>
                        {(s.colors || s.icons) && (
                            <div className="news__samples" aria-hidden="true">
                                {s.colors && <span>{s.colors.map((c) => <i key={c} style={{ background: hex(c) }} />)}</span>}
                                {s.icons && (
                                    <span>
                                        {s.icons.map((name) => {
                                            const Icon = LEAGUE_ICON_COMPONENTS[name];
                                            return <Icon key={name} size={26} />;
                                        })}
                                    </span>
                                )}
                            </div>
                        )}
                        <ul>
                            {s.items.map((i) => (
                                <li key={i.title}>
                                    <strong>{i.title}</strong> {i.text}
                                    {onShow && i.show !== undefined && canShow?.(i.show) !== false && (
                                        <>
                                            {' '}
                                            <button type="button" className="news__show" aria-label={`Show me: ${i.title}`} onClick={() => onShow(i.show!, box.current?.querySelector('.gds-dialog__body')?.scrollTop ?? 0)}>
                                                Show me
                                            </button>
                                        </>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </Dialog>
        </div>,
        document.body
    );
}

/** Opens What's new once per person, on a calm page (lib/calmOpen.ts). The draft deadline goes first, because it runs out. */
export function WhatsNew() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [open, setOpen] = useCalmOpen((u) => newsPending(u) && !deadlinePending());

    if (!open || !user) return null;
    const close = () => {
        markNewsSeen();
        setOpen(false);
    };
    return (
        <WhatsNewDialog
            news={NEWS}
            onClose={close}
            onUpdates={() => {
                close();
                navigate('/updates');
            }}
        />
    );
}
