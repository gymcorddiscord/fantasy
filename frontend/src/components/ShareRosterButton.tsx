import { useState } from 'react';
import { ShareFatIcon } from 'gymcord-design-system';
import type { LeagueMembership } from '../lib/api';
import { ShareRosterDialog } from './ShareRosterDialog';

/** The round Share button. The More menu has Share team stats too, for every other page. */
export function ShareRosterButton({ membership }: { membership: LeagueMembership }) {
    const [sharing, setSharing] = useState(false);
    return (
        <>
            <button type="button" className="rp__share" aria-label="Share team stats" title="Share" onClick={() => setSharing(true)}>
                <ShareFatIcon size={20} />
            </button>
            {sharing && <ShareRosterDialog membership={membership} onClose={() => setSharing(false)} />}
        </>
    );
}
