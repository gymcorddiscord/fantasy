import { useState } from 'react';
import { deadlineEntry, googleCalendarUrl, saveCalendarFile } from '../lib/calendar';

/** The two calendars under "Add draft deadline to calendar" in the Week 1 deadline pop-up. */
export function DeadlineCalendar() {
    const [entry] = useState(deadlineEntry);
    const [said, setSaid] = useState<string | null>(null);
    const google = googleCalendarUrl(entry);
    return (
        <>
            <div className="deadline__choices">
                <a className="gds-dropdown__item" href={google} {...(google.startsWith('https') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                    Google
                </a>
                <button type="button" className="gds-dropdown__item" onClick={async () => setSaid(await saveCalendarFile(entry, 'deadline'))}>
                    Apple/Outlook
                </button>
            </div>
            <span role="status" className="deadline__saved">
                {said}
            </span>
        </>
    );
}
