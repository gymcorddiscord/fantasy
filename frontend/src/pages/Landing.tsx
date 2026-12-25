import { Link } from 'react-router-dom';
import { SignInWithDiscordButton } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { LoginHelp } from '../components/LoginHelp';

export function Landing() {
    const { signInWithDiscord } = useAuth();
    return (
        <main className="page">
            <section className="landing-hero">
                <h1>Fantasy gymnastics for gym fans, by gym fans.</h1>
                <p>Free for Gymcord members, with no ads.</p>
                <div className="cta-row">
                    <SignInWithDiscordButton label="Log in with Discord" onClick={signInWithDiscord} className="landing-discord" />
                </div>
                <LoginHelp />
                <div className="landing-links">
                    <Link to="/why">Why Gymcord Fantasy?</Link>
                    <Link to="/faq">FAQ</Link>
                    <a href="https://gymcorddiscord.github.io/host/">Host a league</a>
                </div>
            </section>
        </main>
    );
}
