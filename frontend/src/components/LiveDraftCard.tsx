import { Link } from 'react-router-dom';
import { IS_TEST_SITE } from '../lib/season';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';

/** Way into the live draft from the Draft tab. Test site only until drafts are shared between players. */
export function LiveDraftCard({ membershipId }: { membershipId: number }) {
    if (!IS_TEST_SITE) return null;
    return (
        <section className="lg-panel lg-panel--row" aria-label="Live draft">
            <div>
                <h2 className="tr-h2">Live draft</h2>
                <p className="tr-meta">Take turns picking on a clock. Practice with your league's teams.</p>
            </div>
            <Link to={`/leagues/${membershipId}/draft`} className="gds-button gds-button--secondary">
                Open practice draft
            </Link>
        </section>
    );
}
