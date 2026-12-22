import { SignInWithDiscordButton } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';

export function Landing() {
    const { signInWithDiscord } = useAuth();
    return (
        <main className="page">
            <section className="landing-hero">
                <h1>Fantasy gymnastics for gym fans, by gym fans.</h1>
                <p>Free to use for Gymcord members and no ads!</p>
                <div className="cta-row">
                    <SignInWithDiscordButton label="Log in with Discord" onClick={signInWithDiscord} className="landing-discord" />
                </div>
            </section>
        </main>
    );
}
