import { SignInWithDiscordButton } from 'gymcord-design-system';
import { useState } from 'react';
import { DISCORD_CHANNEL } from '../lib/discord';
import { markTipSeen, tipSeen, tipSeenAnywhere } from '../lib/seenTips';
import { ThinCloseIcon } from './RowIcons';

/** Closing the card once closes it for good: on every page, and in every league they host now or later. A league that has all its players never shows it. */
export function useAnnounceCardClosed(leagueId: number | undefined): [boolean, () => void] {
    const [, redraw] = useState(0);
    return [
        tipSeenAnywhere('announce-card') || (leagueId !== undefined && tipSeen(`has-players:${leagueId}`)),
        () => {
            markTipSeen('announce-card');
            redraw((n) => n + 1);
        }
    ];
}

/** Invites a league host to post their league, and answers what stops people: may I, and what will it look like? */
export function AnnounceCard({ title, onOpen, onDismiss, onDelete }: { title: string; onOpen: () => void; onDismiss?: () => void; /** Set while nobody else is in the league. */ onDelete?: () => void }) {
    return (
        <section className="ac" aria-label={title}>
            {onDismiss && (
                <button type="button" className="ac__close" aria-label={`Close ${title}`} onClick={onDismiss}>
                    <ThinCloseIcon />
                </button>
            )}
            <h2>{title}</h2>
            <p>Post your league in {DISCORD_CHANNEL} so Gymcord members can join. Any league host can, with no training or special role.</p>
            <div className="ac__actions">
                <SignInWithDiscordButton label="Preview my Discord post" onClick={onOpen} />
            </div>
            <p className="ls-fine">Nothing is posted until you say so.</p>
            {onDelete && (
                <button type="button" className="ac__delete" onClick={onDelete}>
                    Delete league
                </button>
            )}
        </section>
    );
}
