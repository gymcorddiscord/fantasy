import { Button, SignInWithDiscordButton } from 'gymcord-design-system';
import { ReactNode, useState } from 'react';
import { DISCORD_CHANNEL } from '../lib/discord';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { ThinCloseIcon } from './RowIcons';

/** Closing the card on one page closes it on all of them, for that league. */
export function useAnnounceCardClosed(leagueId: number | undefined): [boolean, () => void] {
    const [, redraw] = useState(0);
    return [
        leagueId !== undefined && tipSeen(`announce-card:${leagueId}`),
        () => {
            if (leagueId !== undefined) markTipSeen(`announce-card:${leagueId}`);
            redraw((n) => n + 1);
        }
    ];
}

/** Invites a league host to post their league, and answers what stops people: may I, and what will it look like? */
export function AnnounceCard({ title, onOpen, onDismiss, onDelete, quiet = false, children }: { title: string; /** Gray button, for when something else on the page comes first. */ quiet?: boolean; onOpen: () => void; onDismiss?: () => void; /** Set while nobody else is in the league. */ onDelete?: () => void; children?: ReactNode }) {
    return (
        <section className="ac" aria-label={title}>
            {onDismiss && (
                <button type="button" className="ac__close" aria-label={`Close ${title}`} onClick={onDismiss}>
                    <ThinCloseIcon />
                </button>
            )}
            <h2>{title}</h2>
            <p>Post your league in {DISCORD_CHANNEL} so Gymcord members can join. Any league host can, with no training or special role.</p>
            {children}
            <div className="ac__actions">
                {quiet ? (
                    <Button variant="secondary" onClick={onOpen}>
                        Preview my Discord post
                    </Button>
                ) : (
                    <SignInWithDiscordButton label="Preview my Discord post" onClick={onOpen} />
                )}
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
