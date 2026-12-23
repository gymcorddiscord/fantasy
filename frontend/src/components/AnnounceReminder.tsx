import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { canAnnounce, fetchLeagueDiscord, useDiscordPosting } from '../lib/discord';
import { useSeason } from '../lib/SeasonContext';
import { fetchLeagueTeams } from '../lib/standings';
import { AnnounceCard } from './AnnounceCard';

/** On the league's front page until the host posts it or says "Not now". Only for leagues that draft on the site. */
export function AnnounceReminder({ membership }: { membership: LeagueMembership }) {
    const { league } = membership;
    const { user } = useAuth();
    const season = useSeason();
    const navigate = useNavigate();
    const discordOn = useDiscordPosting();
    const seen = `gymcord-announce-seen:${league.id}`;
    const [notPosted, setNotPosted] = useState(false);
    const [dismissed, setDismissed] = useState(() => localStorage.getItem(seen) === '1');
    const mayAsk = discordOn && !dismissed && user?.id === league.commissionerId && league.draftStyle !== 'previously_drafted' && canAnnounce(league, season.now);

    useEffect(() => {
        if (!mayAsk) return;
        let gone = false;
        Promise.all([fetchLeagueDiscord(league.id), fetchLeagueTeams(league.id)])
            .then(([post, teams]) => !gone && setNotPosted(!post && (league.maxTeams == null || teams.length < league.maxTeams)))
            .catch(() => {});
        return () => {
            gone = true;
        };
    }, [mayAsk, league.id, league.maxTeams]);

    if (!mayAsk || !notPosted) return null;
    return (
        <AnnounceCard
            title="Looking for players?"
            onOpen={() => navigate(`/leagues/${membership.id}/info?settings=announce`)}
            onDismiss={() => {
                localStorage.setItem(seen, '1');
                setDismissed(true);
            }}
        />
    );
}
