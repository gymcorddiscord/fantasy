import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { hostOverride, setHostOverride } from '../lib/hostOverride';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { clockOffsetMs, formatLock, now } from '../lib/season';

const IS_TEST_SITE = import.meta.env.VITE_SITE_ENV === 'test' || import.meta.env.DEV;

// Handy moments in the 2027 season for rehearsing each phase.
const PRESETS: { label: string; iso: string }[] = [
    { label: 'Preseason: day before Week 1 locks', iso: '2027-01-07T17:00:00Z' },
    { label: 'Week 1 is live (Sat Jan 9)', iso: '2027-01-09T20:00:00Z' },
    { label: 'Week 2 open, Week 1 final (Tue Jan 12)', iso: '2027-01-12T17:00:00Z' },
    { label: 'Week 4 open (Tue Jan 26)', iso: '2027-01-26T17:00:00Z' },
    { label: 'Mid-season, Week 7 open (Tue Feb 16)', iso: '2027-02-16T17:00:00Z' },
    { label: 'Season over (Mar 25)', iso: '2027-03-25T17:00:00Z' }
];

/**
 * Orange strip on the test site. Admins and QA accounts also get a "time
 * travel" picker: it shifts the clock for that one user, in the database too,
 * so locks, hidden picks and standings behave as they will on that date.
 */
export function TestSiteBanner() {
    const { user } = useAuth();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const location = useLocation();
    if (!IS_TEST_SITE) return null;
    const leagueMember = location.pathname.match(/^\/leagues\/(\d+)/)?.[1] ?? null;
    const hostView = leagueMember ? hostOverride(leagueMember) : null;

    function toggleHost() {
        if (!leagueMember) return;
        // Cycle: user role (real) -> league host -> player -> user role.
        setHostOverride(leagueMember, hostView == null ? true : hostView ? false : null);
        window.location.reload();
    }

    const canTravel = Boolean(user && (user.role === 'admin' || (user.email ?? '').endsWith('@gymcord.test')));
    const traveling = Math.abs(clockOffsetMs()) > 60000;

    async function travel(iso: string | null) {
        setBusy(true);
        setError(null);
        const { error: rpcError } = await supabase.rpc('set_time_travel', { p_as_of: iso });
        if (rpcError) {
            setError(rpcError.message);
            setBusy(false);
            return;
        }
        window.location.reload();
    }

    return (
        <div className={`test-site-banner${traveling ? ' test-site-banner--traveling' : ''}`} role="status">
            <span className="test-site-banner__text">
                TEST SITE
                {traveling ? (
                    <> · it's {formatLock(now())}</>
                ) : (
                    <span className="test-site-banner__long">: changes here use the real database. Play in QA leagues.</span>
                )}
            </span>
            {canTravel && (
                <span className="time-travel">
                    <button type="button" className="time-travel__toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                        {traveling ? 'Change date' : 'Time travel'}
                    </button>
                    {open && (
                        <div className="time-travel__menu" role="menu">
                            {PRESETS.map((p) => (
                                <button key={p.iso} type="button" role="menuitem" disabled={busy} onClick={() => travel(p.iso)}>
                                    {p.label}
                                </button>
                            ))}
                            <label className="time-travel__custom">
                                Custom
                                <input
                                    type="datetime-local"
                                    disabled={busy}
                                    onChange={(e) => e.target.value && travel(new Date(e.target.value).toISOString())}
                                />
                            </label>
                            {traveling && (
                                <button type="button" role="menuitem" className="time-travel__reset" disabled={busy} onClick={() => travel(null)}>
                                    Back to real time
                                </button>
                            )}
                            {error && <div className="time-travel__error">{error}</div>}
                        </div>
                    )}
                </span>
            )}
            {user && leagueMember && (
                <button
                    type="button"
                    className={`test-host-toggle${hostView != null ? ' test-host-toggle--set' : ''}`}
                    onClick={toggleHost}
                    title="Test site only: see this league as its league host or as a player. Tap to switch."
                >
                    <span className="test-host-toggle__long">View: </span>
                    {hostView == null ? 'User role' : hostView ? 'League host' : 'Player'}
                </button>
            )}
            {!traveling && (
                <a href="/gymcord-fantasy-web-app/" className="test-site-banner__stable">
                    Stable site
                </a>
            )}
        </div>
    );
}
