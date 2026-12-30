import { useCallback, useEffect, useState } from 'react';
import { Button } from 'gymcord-design-system';
import type { League } from '../lib/api';
import { discordChannelUrl, fetchLeagueDiscord, openLeagueChannel, type LeagueDiscord } from '../lib/discord';

/** A slow draft needs the league's private channel, because that's where the bot tags people. Links to it, or lets the host make it. */
export function DiscordChannelNote({ league, isHost, primary, link }: { league: League; isHost: boolean; /** Nothing else on the card is the main thing to do. */ primary: boolean; /** Show the way to the channel once there is one. */ link: boolean }) {
    /** Undefined until we've looked. */
    const [discord, setDiscord] = useState<LeagueDiscord | null | undefined>(undefined);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const look = useCallback(() => fetchLeagueDiscord(league.id).then(setDiscord), [league.id]);
    useEffect(() => {
        look();
    }, [look]);

    async function make() {
        setBusy(true);
        setError(null);
        try {
            await openLeagueChannel(league.id);
            await look();
        } catch (e) {
            setError((e as Error).message);
        }
        setBusy(false);
    }

    if (discord === undefined) return null;
    const url = discordChannelUrl(discord);
    if (url && !link) return null;
    if (url) {
        return (
            <a className="gds-button gds-button--secondary" href={url} target="_blank" rel="noreferrer">
                Open your league’s channel
            </a>
        );
    }
    if (!isHost) return null;
    return (
        <div className="ld-slowno ld-slowno--do">
            <p role={error ? 'alert' : undefined}>
                {error ?? 'Your league doesn’t have a Discord channel yet, and the bot needs one to tag people. It can make a private one for everyone in your league.'}
            </p>
            <Button variant={primary ? 'primary' : 'secondary'} disabled={busy} onClick={make}>
                {busy ? 'Making the channel' : error ? 'Try again' : 'Make the channel'}
            </Button>
        </div>
    );
}
