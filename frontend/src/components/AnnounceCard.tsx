import { Button, CloseIcon, SignInWithDiscordButton } from 'gymcord-design-system';
import { ReactNode, useState } from 'react';
import { DISCORD_CHANNEL } from '../lib/discord';

/** Closing the card on one page closes it on all of them, for that league. */
export function useAnnounceCardClosed(leagueId: number | undefined): [boolean, () => void] {
    const key = `gymcord-announce-seen:${leagueId}`;
    const [, redraw] = useState(0);
    return [
        localStorage.getItem(key) === '1',
        () => {
            localStorage.setItem(key, '1');
            redraw((n) => n + 1);
        }
    ];
}

/** Invites a league host to post their league, and answers what stops people: may I, and what will it look like? */
export function AnnounceCard({ title, onOpen, onDismiss, quiet = false, children }: { title: string; /** Gray button, for when something else on the page comes first. */ quiet?: boolean; onOpen: () => void; onDismiss?: () => void; children?: ReactNode }) {
    return (
        <section className="ac" aria-label={title}>
            {onDismiss && (
                <button type="button" className="ac__close" aria-label={`Close ${title}`} onClick={onDismiss}>
                    <CloseIcon size={16} />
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
        </section>
    );
}
