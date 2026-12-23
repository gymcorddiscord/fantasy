import { Link } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useRefresh } from '../lib/refresh';
import { checkSiteSwitch } from '../lib/siteSwitch';
import '../styles/site-closed.css';

export const DEFAULT_CLOSED_MESSAGE = 'We\u2019re updating Gymcord Fantasy. Drafts are paused and your saved teams are safe.';

/** What players see. Also the preview on the Admin page. */
export function ClosedCard({ message, heading: Heading = 'h1' }: { message: string; heading?: 'h1' | 'p' }) {
    return (
        <div className="closed-card">
            <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={64} height={64} />
            <Heading className="closed-card__title">We&rsquo;ll be back soon</Heading>
            <p>{message || DEFAULT_CLOSED_MESSAGE}</p>
        </div>
    );
}

/** Takes the place of every page while the site is closed. The page underneath is hidden, not lost (styles/site-closed.css). */
export function SiteClosed({ message }: { message: string }) {
    const { user, outsider, signInWithDiscord } = useAuth();
    useRefresh(checkSiteSwitch);
    return (
        <main className="site-closed">
            <ClosedCard message={message} />
            {!user && !outsider && (
                <button type="button" className="site-closed__login" onClick={signInWithDiscord}>
                    Site admin login
                </button>
            )}
        </main>
    );
}

/** So an admin can't forget the switch is on. */
export function ClosedBar() {
    return (
        <div className="closed-bar" role="status">
            The site is closed to players. <Link to="/admin?tab=site">Open it</Link>
        </div>
    );
}
