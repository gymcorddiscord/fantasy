import { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CalendarIcon, ChevronDownIcon } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { useCalmOpen } from '../lib/calmOpen';
import { draftsBy, deadlinePending, markDeadlineSeen } from '../lib/draftDeadline';
import { lazyPage, PageErrorBoundary } from '../lib/lazyPage';
import { useModals } from '../lib/ModalsContext';
import '../styles/draft-deadline.css';

const DeadlineCalendar = lazyPage(() => import('./DeadlineCalendar'), 'DeadlineCalendar');

/** Tells each person once when leagues have to finish drafting to play Week 1. Opens by itself on a calm page (lib/calmOpen.ts). */
export function DraftDeadline() {
    const { openCreateLeague } = useModals();
    const [open, setOpen] = useCalmOpen(deadlinePending);
    const [calendars, setCalendars] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        // Seen as soon as it shows, not when it's closed, so a refresh doesn't bring it back.
        markDeadlineSeen();
        DeadlineCalendar.preload();
        const opener = document.activeElement as HTMLElement | null;
        const panel = box.current?.querySelector<HTMLElement>('.gds-dialog');
        panel?.setAttribute('tabindex', '-1');
        panel?.focus({ preventScroll: true });
        // Keep the keyboard and screen readers in the pop-up while it's open.
        const page = document.getElementById('root');
        page?.setAttribute('inert', '');
        return () => {
            page?.removeAttribute('inert');
            opener?.focus({ preventScroll: true });
        };
    }, [open]);
    if (!open) return null;
    const close = () => setOpen(false);
    return createPortal(
        <div className="deadline" ref={box}>
            <Dialog
                open
                ariaLabel="Finish drafting to play Week 1"
                onClose={close}
                actions={
                    <>
                        <Button
                            variant="secondary"
                            onClick={() => {
                                close();
                                openCreateLeague();
                            }}
                        >
                            Create a league
                        </Button>
                        <Button onClick={close}>Got it</Button>
                    </>
                }
            >
                <p>
                    Season starts on Jan 8, so leagues that want to play week 1 should finish drafting by <strong>{draftsBy()}</strong> to give everyone time to set lineups.
                </p>
                <div className="deadline__calendar">
                    <button type="button" className="gds-dropdown__trigger deadline__add" aria-expanded={calendars} onClick={() => setCalendars((c) => !c)}>
                        <CalendarIcon size={18} />
                        <span className="gds-dropdown__label">Add draft deadline to calendar</span>
                        <ChevronDownIcon size={16} className={`gds-dropdown__chevron${calendars ? ' gds-dropdown__chevron--open' : ''}`} />
                    </button>
                    {calendars && (
                        <PageErrorBoundary path="calendar">
                            <Suspense fallback={null}>
                                <DeadlineCalendar />
                            </Suspense>
                        </PageErrorBoundary>
                    )}
                </div>
            </Dialog>
        </div>,
        document.body
    );
}
