import { Card, Heading, SignInWithDiscordButton, Text } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { setPendingStats } from '../lib/pendingJoin';

/** Gymnast stats for someone who isn't logged in. After logging in they come back to the stats. */
export function StatsLogin() {
    const { signInWithDiscord } = useAuth();
    return (
        <main className="page-narrow">
            <Card elevation="raised">
                <div className="wizard-panel">
                    <Heading level={2}>Log in to see gymnast stats</Heading>
                    <Text>They’re for members of the Gymcord Discord.</Text>
                    <SignInWithDiscordButton
                        label="Log in with Discord"
                        onClick={() => {
                            setPendingStats();
                            signInWithDiscord();
                        }}
                    />
                </div>
            </Card>
        </main>
    );
}
