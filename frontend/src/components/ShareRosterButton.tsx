import { useState } from 'react';
import { ShareFatIcon } from 'gymcord-design-system';
import type { Gymnast, LeagueMembership } from '../lib/api';
import { ShareRosterDialog } from './ShareRosterDialog';

/** The round Share button. The More menu has Share your team too, for every other page. */
export function ShareRosterButton({ membership, gymnasts }: { membership: LeagueMembership; gymnasts: Gymnast[] }) {
    const [sharing, setSharing] = useState(false);
    return (
        <>
            <button type="button" className="rp__share" aria-label="Share your team" title="Share" onClick={() => setSharing(true)}>
                <ShareFatIcon size={20} />
            </button>
            {sharing && <ShareRosterDialog membership={membership} gymnasts={gymnasts} onClose={() => setSharing(false)} />}
        </>
    );
}
