import { Link } from 'react-router-dom';
import { Button } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';

/** Shown in place of any page that needs a login, to people who aren't in the Gymcord Discord server. Offers no invite on purpose. */
export function MembersOnly() {
    const { outsider, logout } = useAuth();
    if (!outsider) return null;
    return (
        <main className="page">
            <section className="landing-hero">
                <h1>Only Gymcord members can play</h1>
                <p>
                    You&rsquo;re logged in as {outsider.displayName}, and that account isn&rsquo;t in the Gymcord Discord. If you&rsquo;re a member with
                    another account, log out and use that one.
                </p>
                <div className="cta-row">
                    <Button onClick={logout}>Log out</Button>
                </div>
                <Link to="/public/gymnasts" className="landing-stats">
                    Browse gymnast stats
                </Link>
            </section>
        </main>
    );
}
