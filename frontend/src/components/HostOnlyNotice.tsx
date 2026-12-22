import { Link } from 'react-router-dom';
import { LeagueMembership } from '../lib/api';

/** Shown where a player's own team would be, for a league host who isn't playing. */
export function HostOnlyNotice({ membership, what }: { membership: LeagueMembership; what?: string }) {
    return (
        <section className="lu-empty host-only">
            <h2>You're hosting, not playing</h2>
            <p>{what ?? `You run ${membership.league.name} without a team of your own.`} Roster moves and requests are on the Trades tab.</p>
            <Link to={`/leagues/${membership.id}/leaderboard`} className="gds-button gds-button--primary">
                See the teams
            </Link>
        </section>
    );
}
