import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, Heading, SignInWithDiscordButton, Text } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { limitName } from '../lib/names';
import { setPendingCreate, takePendingCreate } from '../lib/pendingJoin';
import { LoginHelp } from '../components/LoginHelp';

/**
 * #/create, where the host page (gymcorddiscord.github.io/host/) sends people:
 * opens the Create a league form over their usual page, after a login if needed.
 */
export function CreateLink() {
    const [params] = useSearchParams();
    const name = limitName((params.get('name') ?? '').trim(), '');
    const { user, loading, signInWithDiscord } = useAuth();
    const { openCreateLeagueNamed } = useModals();
    const navigate = useNavigate();

    useEffect(() => {
        if (!user) return;
        // One left from a login they didn't finish would replace this name.
        takePendingCreate();
        openCreateLeagueNamed(name);
        navigate('/home', { replace: true });
    }, [user, name, openCreateLeagueNamed, navigate]);

    if (loading || user) return null;
    return (
        <main className="page-narrow">
            <Card elevation="raised">
                <div className="wizard-panel">
                    <Heading level={2}>Log in to create your league</Heading>
                    <Text>The form opens right after.</Text>
                    <SignInWithDiscordButton
                        label="Log in with Discord"
                        onClick={() => {
                            setPendingCreate(name);
                            signInWithDiscord();
                        }}
                    />
                    <LoginHelp />
                </div>
            </Card>
        </main>
    );
}
