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
import { markNewsSeen, NEWS, newsPending } from '../lib/whatsNew';
import '../styles/whats-new.css';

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
            onClose={close}
            onUpdates={() => {
                close();
                navigate('/updates');
            }}
        />
    );
}
