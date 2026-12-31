import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { canAnnounce, fetchLeagueDiscord, needsPost, useDiscordPosting } from '../lib/discord';
import { useSeason } from '../lib/SeasonContext';
import { fetchLeagueTeams } from '../lib/standings';
import { AnnounceCard, useAnnounceCardClosed } from './AnnounceCard';
import { DeleteLeagueDialog } from './DeleteLeague';
import { useToast } from './Toast';

/** On the league's front page until the host posts it, closes it, or the league is full or has drafted. `drafted`: the host has a roster, which is how we know in a league that drafts elsewhere. */
export function AnnounceReminder({ membership, drafted = false }: { membership: LeagueMembership; drafted?: boolean }) {
    const { league } = membership;
    const { user } = useAuth();
    const season = useSeason();
    const navigate = useNavigate();
    const discordOn = useDiscordPosting();
    const toast = useToast();
    const [deleting, setDeleting] = useState(false);
    const [notPosted, setNotPosted] = useState(false);
    const [closed, close] = useAnnounceCardClosed(league.id);
    const mayAsk = discordOn && !closed && user?.id === league.commissionerId && !(league.draftStyle === 'previously_drafted' && drafted) && canAnnounce(league, season.now);

    useEffect(() => {
        if (!mayAsk) return;
        let gone = false;
        Promise.all([fetchLeagueDiscord(league.id), fetchLeagueTeams(league.id)])
            .then(([post, teams]) => !gone && setNotPosted(needsPost(league, post, teams.length)))
            .catch(() => {});
        return () => {
            gone = true;
        };
    }, [mayAsk, league.id, league.maxTeams]);

    if (!mayAsk || !notPosted) return null;
    return (
        <>
            <AnnounceCard
                title="Looking for players?"
                onOpen={() => navigate(`/leagues/${membership.id}/info?settings=announce`)}
                onDismiss={close}
                onDelete={membership.alone ? () => setDeleting(true) : undefined}
            />
            {deleting && (
                <DeleteLeagueDialog
                    league={league}
                    teamCount={1}
                    alone
                    onClose={() => setDeleting(false)}
                    onDeleted={() => {
                        toast(`${league.name} was deleted`, 'success');
                        navigate('/home');
                    }}
                />
            )}
        </>
    );
}
