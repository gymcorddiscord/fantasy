import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Heading, LoadingIndicator, SignInWithDiscordButton, Text } from 'gymcord-design-system';
import { api, type LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { setPendingLeague } from '../lib/pendingJoin';
import { leagueStartPage } from '../lib/predraft';
import { LoginHelp } from '../components/LoginHelp';
import { now } from '../lib/season';

/** A league that doesn't draft in turns has no draft page. */
const draftPage = (m: LeagueMembership) => (m.league.draftStyle === 'live' ? `/leagues/${m.id}/draft` : leagueStartPage(m));
/** Someone who had to log in first comes back without the /draft part, so a slow draft that's on goes there too. */
const slowDraftOn = ({ league: l }: LeagueMembership) => l.slowDraft && !l.autodraftCompletedAt && Boolean(l.autodraftStartAt) && Date.parse(l.autodraftStartAt!) <= now().getTime();

/**
 * Where the link in a league's Discord channel goes. Team pages have a
 * different address for each person, so this finds yours and opens it.
 */
export function LeagueLink() {
    const { leagueId } = useParams<{ leagueId: string }>();
    const { pathname, search } = useLocation();
    /** The bot's "Make your pick" button. */
    const toDraft = pathname.endsWith('/draft');
    /** The links in the pinned rules, with the tab to open. */
    const trades = !pathname.endsWith('/trades') ? null : new URLSearchParams(search).get('tab') === 'requests' ? 'requests' : 'trades';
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
                if (mine) navigate(trades ? `/leagues/${mine.id}/trades${trades === 'requests' ? '?tab=requests' : ''}` : toDraft || slowDraftOn(mine) ? draftPage(mine) : leagueStartPage(mine), { replace: true });
                else setProblem('not-in');
            })
            .catch(() => {
                if (!cancelled) setProblem('failed');
            });
        return () => {
            cancelled = true;
        };
    }, [id, user?.id, attempt, navigate, toDraft, trades]);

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
                                if (id !== null) setPendingLeague(id, trades);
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
