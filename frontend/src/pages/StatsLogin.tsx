import { useLocation } from 'react-router-dom';
import { Card, Heading, SignInWithDiscordButton, Text } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { setPendingStats } from '../lib/pendingJoin';
import { LoginHelp } from '../components/LoginHelp';

/** Gymnast stats or Injuries for someone who isn't logged in. After logging in they come back to that page. */
export function StatsLogin() {
    const page = useLocation().pathname === '/injuries' ? '/injuries' : '/gymnasts';
    const { signInWithDiscord } = useAuth();
    return (
        <main className="page-narrow">
            <Card elevation="raised">
                <div className="wizard-panel">
                    <Heading level={2}>{page === '/injuries' ? 'Log in to see injuries' : 'Log in to see gymnast stats'}</Heading>
                    <Text>{page === '/injuries' ? 'The list is' : 'They’re'} for members of the Gymcord Discord.</Text>
                    <SignInWithDiscordButton
                        label="Log in with Discord"
                        onClick={() => {
                            setPendingStats(page);
                            signInWithDiscord();
                        }}
                    />
                    <LoginHelp />
                </div>
            </Card>
        </main>
    );
}
