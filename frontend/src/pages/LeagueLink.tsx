import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Heading, LoadingIndicator, SignInWithDiscordButton, Text } from 'gymcord-design-system';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { setPendingLeague } from '../lib/pendingJoin';
import { leagueStartPage } from '../lib/predraft';
import { LoginHelp } from '../components/LoginHelp';

/**
 * Where the link in a league's Discord channel goes. Team pages have a
 * different address for each person, so this finds yours and opens it.
 */
export function LeagueLink() {
    const { leagueId } = useParams<{ leagueId: string }>();
    const id = /^\d{1,15}$/.test(leagueId ?? '') ? Number(leagueId) : null;
    const { user, signInWithDiscord } = useAuth();
    const navigate = useNavigate();
    const [problem, setProblem] = useState<'not-in' | 'failed' | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!user) return;
        if (id === null) {
            setProblem('not-in');
            return;
        }
        let cancelled = false;
        setProblem(null);
        api.getMembership(id)
            .then((mine) => {
                if (cancelled) return;
                if (mine) navigate(leagueStartPage(mine), { replace: true });
                else setProblem('not-in');
            })
            .catch(() => {
                if (!cancelled) setProblem('failed');
            });
        return () => {
            cancelled = true;
        };
    }, [id, user?.id, attempt, navigate]);

    if (user && !problem) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    return (
        <main className="page-narrow">
            <Card elevation="raised">
                {!user ? (
                    <div className="wizard-panel">
                        <Heading level={2}>Log in to open your league</Heading>
                        <Text>We'll take you straight to your team.</Text>
                        <SignInWithDiscordButton
                            label="Log in with Discord"
                            onClick={() => {
                                if (id !== null) setPendingLeague(id);
                                signInWithDiscord();
                            }}
                        />
                        <LoginHelp />
                    </div>
                ) : problem === 'failed' ? (
                    <div className="wizard-panel" data-load-failed>
                        <Heading level={2}>Couldn't open your league</Heading>
                        <Text>Check your connection and try again.</Text>
                        <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
                    </div>
                ) : (
                    <div className="wizard-panel">
                        <Heading level={2}>You're not in this league</Heading>
                        <Text>If you should be, check that you're logged in with the right Discord account, or ask the league host for an invite.</Text>
                        <Button onClick={() => navigate('/home')}>Go to my leagues</Button>
                    </div>
                )}
            </Card>
        </main>
    );
}
