import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { League } from '../lib/api';
import { canStillRun, type InjuryDraft, type InjuryDraftState } from '../lib/injuryDraft';
import { formatLock, now, seasonFor } from '../lib/season';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { ThinCloseIcon } from './RowIcons';
import '../styles/injury-draft.css';

/** On Lineups and your roster while the injury draft is open: what you can do, and where. Rosters can't change on those pages until it's done. */
export function InjuryDraftNotice({ memberId, draft, always }: { memberId: number; draft: InjuryDraft; /** Also for a team with nobody to replace, where the page has to explain why rosters can't change. */ always?: boolean }) {
    const mine = draft.gymnasts.filter((g) => g.onList && g.memberId === memberId).length;
    if (mine === 0 && !always) return null;
    return (
        <section className="ij-notice" aria-label="Injury draft">
            <h2>The injury draft is open</h2>
            <p>
                {mine > 0 ? `You can replace ${mine === 1 ? '1 injured gymnast' : `${mine} injured gymnasts`} from the draft pool. Make your trade list by ` : 'Nobody can add or drop gymnasts until it runs '}
                <span className="ij-when">{formatLock(draft.runAt)}.</span>
            </p>
            <Link to={`/leagues/${memberId}/trades`}>{mine > 0 ? 'Go to your trade list' : 'Go to Trades'}</Link>
        </section>
    );
}

/** For the league host on Lineups, once a team has someone out long term, until they set one up or close this. */
export function InjuryDraftInvite({ memberId, league, state }: { memberId: number; league: League; state: InjuryDraftState }) {
    const tip = `injury-draft:${league.id}-${seasonFor(now())}` as const;
    const [closed, setClosed] = useState(() => tipSeen(tip));
    // Right after the draft there's nobody to replace yet, and "Your team is drafted" is in this spot.
    const justDrafted = league.autodraftCompletedAt !== null && now().getTime() - new Date(league.autodraftCompletedAt).getTime() < 2 * 24 * 3600_000;
    if (closed || justDrafted || !state.on || !state.longTerm || state.draft || !canStillRun(state.latest, now())) return null;
    return (
        <section className="ij-notice ij-notice--x" aria-label="Preseason injury draft">
            <button
                type="button"
                className="ij-notice__close"
                aria-label="Close this note"
                onClick={() => {
                    markTipSeen(tip);
                    setClosed(true);
                }}
            >
                <ThinCloseIcon />
            </button>
            <h2>Preseason injury draft</h2>
            <p>As the league host, you can let teams replace injured gymnasts from the draft pool before Week&nbsp;1 locks.</p>
            <Link to={`/leagues/${memberId}/trades?tab=host`}>Set it up</Link>
        </section>
    );
}
