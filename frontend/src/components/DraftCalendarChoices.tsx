import { useEffect, useState } from 'react';
import type { LeagueMembership } from '../lib/api';
import { type CalendarEntry, draftEntry, freshDraftEntry, googleCalendarUrl, saveCalendarFile } from '../lib/calendar';
import { useToast } from './Toast';

/** The two calendars under "Add draft to calendar" in the More menu. They wait a moment for the league host's latest draft time. */
export function DraftCalendarChoices({ membership, onDone }: { membership: LeagueMembership; onDone: () => void }) {
    const toast = useToast();
    const [entry, setEntry] = useState<CalendarEntry | null>(null);
    useEffect(() => {
        let gone = false;
        // Without an answer, what this page already knows is good enough.
        freshDraftEntry(membership).catch(() => draftEntry(membership.league, new Date(membership.league.autodraftStartAt!).getTime(), { playing: membership.isPlaying })).then((e) => !gone && setEntry(e));
        return () => {
            gone = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    if (!entry) return <DraftCalendarLoading />;
    const google = googleCalendarUrl(entry);
    return (
        <>
            <a role="menuitem" className="gds-dropdown__item nav-gear-menu__sub" href={google} {...(google.startsWith('https') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} onClick={onDone}>
                Google Calendar
            </a>
            <button
                type="button"
                role="menuitem"
                className="gds-dropdown__item nav-gear-menu__sub"
                onClick={async () => {
                    onDone();
                    const said = await saveCalendarFile(entry);
                    if (said) toast(said, 'success');
                }}
            >
                Apple or Outlook
            </button>
        </>
    );
}

export function DraftCalendarLoading() {
    return (
        <>
            {['Google Calendar', 'Apple or Outlook'].map((name) => (
                <button key={name} type="button" role="menuitem" className="gds-dropdown__item nav-gear-menu__sub" disabled>
                    {name}
                </button>
            ))}
        </>
    );
}
