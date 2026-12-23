import { Button, SignInWithDiscordButton } from 'gymcord-design-system';
import { ReactNode } from 'react';
import { DISCORD_CHANNEL } from '../lib/discord';

/** Invites a league host to post their league, and answers what stops people: may I, and what will it look like? */
export function AnnounceCard({ title, onOpen, onDismiss, quiet = false, children }: { title: string; /** Gray button, for when something else on the page comes first. */ quiet?: boolean; onOpen: () => void; onDismiss?: () => void; children?: ReactNode }) {
    return (
        <section className="ac" aria-label={title}>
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
                {onDismiss && (
                    <button type="button" className="ac__dismiss" onClick={onDismiss}>
                        Not now
                    </button>
                )}
            </div>
            <p className="ls-fine">Nothing is posted until you say so.</p>
        </section>
    );
}
