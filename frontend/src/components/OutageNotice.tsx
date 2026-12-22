import { useOutage } from '../lib/outage';

/** Shown on every page while the database can't be reached. Stands in for the loading animation (styles/shared.css). */
export function OutageNotice() {
    const outage = useOutage();
    if (outage === 'none') return null;
    return (
        <div className="outage" role="status">
            <strong>{outage === 'offline' ? "You're offline." : "We're having trouble right now."}</strong>{' '}
            <span>Your saved teams are safe. This page will load again when {outage === 'offline' ? "you're back online" : "we're back"}.</span>
        </div>
    );
}
