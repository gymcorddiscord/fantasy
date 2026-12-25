import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { switcherTourPending } from '../lib/firstRun';
import { LEAGUE_ICON_COMPONENTS } from '../lib/leagueIcons';
import { TEAM_COLOR_SWATCHES } from '../lib/teamColors';
import { draftIsOn, markNewsSeen, NEWS, newsPage, newsPending } from '../lib/whatsNew';
import '../styles/whats-new.css';

/** Let the page settle first, so it doesn't open over something that's still loading. */
const SETTLE_MS = 1200;
/** How often it looks again while their league is drafting. */
const DRAFT_CHECK_MS = 60_000;
/** Another pop-up, a guide, or a draft that's on comes first. */
const BUSY = '.gds-dialog, .tour, .full-page-loader, [data-guide-next], [data-draft-on]';

const hex = (label: string) => TEAM_COLOR_SWATCHES.find((s) => s.label === label)!.hex;
const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(NEWS.date));

export function WhatsNewDialog({ onClose, onUpdates }: { onClose: () => void; onUpdates: () => void }) {
    const box = useRef<HTMLDivElement>(null);
    // Keep the keyboard and screen readers in the pop-up while it's open.
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const page = document.getElementById('root');
        page?.setAttribute('inert', '');
        // So the arrow keys can scroll it.
        box.current?.querySelector('.gds-dialog__body')?.setAttribute('tabindex', '0');
        // Start on the pop-up itself. Starting on the X would draw a circle around it.
        const panel = box.current?.querySelector<HTMLElement>('.gds-dialog');
        panel?.setAttribute('tabindex', '-1');
        panel?.focus({ preventScroll: true });
        return () => {
            page?.removeAttribute('inert');
            opener?.focus({ preventScroll: true });
        };
    }, []);
    return createPortal(
        <div className="news" ref={box}>
            <Dialog
                open
                size="lg"
                title="What’s new"
                onClose={onClose}
                actions={
                    <>
                        <button type="button" className="news__all" onClick={onUpdates}>
                            See all updates
                        </button>
                        <Button onClick={onClose}>Got it</Button>
                    </>
                }
            >
                <p className="news__date">{day}</p>
                {NEWS.sections.map((s) => (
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

/** Opens What's new once per person, on a calm page, with nothing else open. Never while they're in a live draft (Christa's rule). */
export function WhatsNew() {
    const { user } = useAuth();
    const { createLeagueOpen, rosterMembershipId } = useModals();
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);

    // With ?settings= the page is about to open a form, like the Discord post.
    const busy = createLeagueOpen || rosterMembershipId !== null || new URLSearchParams(search).has('settings');
    useEffect(() => {
        if (!user || open || busy || !newsPage(pathname) || !newsPending(user)) return;
        const calm = () => !document.hidden && !switcherTourPending(user.id) && !document.querySelector(BUSY);
        let stopped = false;
        let t = 0;
        const look = async () => {
            // Closed on another device in the meantime.
            if (!newsPending(user)) return;
            let wait = SETTLE_MS;
            if (calm()) {
                // If it can't tell, it waits too.
                const drafting = await draftIsOn(user.id).catch(() => true);
                if (stopped) return;
                if (!drafting && calm()) return setOpen(true);
                if (drafting) wait = DRAFT_CHECK_MS;
            }
            t = window.setTimeout(look, wait);
        };
        t = window.setTimeout(look, SETTLE_MS);
        return () => {
            stopped = true;
            window.clearTimeout(t);
        };
    }, [user, open, busy, pathname]);

    if (!open || !user) return null;
    const close = () => {
        markNewsSeen();
        setOpen(false);
    };
    return (
        <WhatsNewDialog
            onClose={close}
            onUpdates={() => {
                close();
                navigate('/updates');
            }}
        />
    );
}
