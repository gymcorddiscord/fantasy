import { ReactNode } from 'react';
import type { LeagueMembership } from '../lib/api';
import { draftWhen, isPreDraft } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';
import { formatLock } from '../lib/season';
import '../styles/preseason.css';

/** Keeps a date on one line. */
const unbroken = (text: string) => text.replace(/\w{3}, \w{3} \d.*/, (date) => date.replace(/ /g, '\u00a0'));

/** The card on Leaderboard, Trades and Analytics before there's anything to show: what starts, and when. */
export function PreseasonCard({ membership, title, at, children }: { membership: LeagueMembership; title: string; at?: Date; children?: ReactNode }) {
    const { now } = useSeason();
    // Until the draft, that's the next thing to happen, so it's the one thing to say.
    const line = isPreDraft(membership.league) ? unbroken(draftWhen(membership.league, now)) : children;
    return (
        <section className="pre-card">
            <h2>{title}</h2>
            {at && <p className="pre-card__when">{formatLock(at)}</p>}
            {line && <p>{line}</p>}
        </section>
    );
}
