import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LeagueMembership } from '../lib/api';
import { LIVE_DRAFTS } from '../lib/liveDraft';
import { supabase } from '../lib/supabase';
import type { DraftView } from '../lib/useSharedDraft';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';

/** Way into the draft room from the Draft tab, for leagues with a live draft still to come. */
export function LiveDraftCard({ membership, onDone, onStart }: { membership: LeagueMembership; onDone?: () => void; onStart?: () => void }) {
    const real = membership.league.draftStyle === 'live' && !membership.league.autodraftCompletedAt;
    const phase = useDraftPhase(real ? membership.leagueId : null);
    useEffect(() => {
        if (phase === 'done') onDone?.();
        if (phase === 'live') onStart?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    if (!real) return null;
    const on = phase === 'live';
    return (
        <section className="lg-panel lg-panel--row" aria-label="Live draft" data-draft-on={on || undefined}>
            <div>
                <h2 className="tr-h2">{on ? 'The draft is on' : 'Live draft'}</h2>
                <p className="tr-meta">
                    {on ? 'Teams are picking now.' : 'Teams take turns picking here. Come in a few minutes early.'}
                </p>
            </div>
            <Link to={`/leagues/${membership.id}/draft`} className={`gds-button gds-button--${on ? 'primary' : 'secondary'}`}>
                {on ? 'Join the draft' : 'Open the draft room'}
            </Link>
            {LIVE_DRAFTS && !on && membership.isPlaying && (
                <Link className="draft-side__link" to={`/leagues/${membership.id}/draft/practice`}>
                    Try a practice draft
                </Link>
            )}
        </section>
    );
}

/** Looks in on a league's live draft every so often, without counting as being in the room. */
function useDraftPhase(leagueId: number | null): DraftView['phase'] | null {
    const [phase, setPhase] = useState<DraftView['phase'] | null>(null);
    useEffect(() => {
        if (leagueId == null) return;
        let stopped = false;
        async function look() {
            if (document.hidden) return;
            const { data } = await supabase.rpc('live_draft_sync', { p_league: leagueId, p_have: 0, p_undos: 0, p_here: false });
            if (!stopped && data) setPhase((data as DraftView).phase);
        }
        look();
        const id = window.setInterval(look, 10_000);
        document.addEventListener('visibilitychange', look);
        return () => {
            stopped = true;
            window.clearInterval(id);
            document.removeEventListener('visibilitychange', look);
        };
    }, [leagueId]);
    return phase;
}
