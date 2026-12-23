import { useRef } from 'react';
import { Dropdown, SegmentedToggle } from 'gymcord-design-system';
import { conferenceLimit, conferenceOf, conferencesOf, FRESHMEN, ONE_PER_SCHOOL, PoolCheck, PoolLimit } from '../lib/draftPool';
import type { Gymnast } from '../lib/api';

/** Off unless the host turns it on. Then they pick freshmen, one conference or one gymnast per school, and see if that's enough gymnasts. */
export function PoolLimitField({
    value,
    onChange,
    everyone,
    check,
    draftsOnSite
}: {
    value: PoolLimit;
    onChange: (limit: PoolLimit) => void;
    /** Every active gymnast, for the list of conferences. Null while loading. */
    everyone: Gymnast[] | null;
    check: PoolCheck;
    draftsOnSite: boolean;
}) {
    const conference = conferenceOf(value);
    const menuBox = useRef<HTMLDivElement>(null);
    return (
        <div className="ls-field">
            <label className="ls-check">
                <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? FRESHMEN : null)} />
                Limit who can be drafted
            </label>
            {value !== null && (
                <div className="pool-limit">
                    <SegmentedToggle
                        size="sm"
                        value={conference !== null ? 'conference' : value === ONE_PER_SCHOOL ? 'school' : 'freshmen'}
                        onChange={(v) => onChange(v === 'freshmen' ? FRESHMEN : v === 'school' ? ONE_PER_SCHOOL : conferenceLimit(''))}
                        options={[
                            { value: 'freshmen', label: 'Freshmen only' },
                            { value: 'conference', label: 'One conference' },
                            { value: 'school', label: 'One per school' }
                        ]}
                    />
                    {conference !== null && (
                        <div ref={menuBox} onClick={() => requestAnimationFrame(() => menuBox.current?.scrollIntoView({ block: 'nearest' }))}>
                            <Dropdown
                                placeholder="Pick a conference"
                                value={conference}
                                options={(everyone ? conferencesOf(everyone) : []).map((c) => ({ value: c, label: c }))}
                                onChange={(c) => onChange(conferenceLimit(c))}
                            />
                        </div>
                    )}
                    {check.text && (
                        <p className={`cl-deadline${check.ok ? '' : ' cl-deadline--error'}`} role="status">
                            {check.text}
                        </p>
                    )}
                    {check.warning && <p className="ls-warn">{check.warning}</p>}
                    <p className="ls-fine">
                        Waivers and trades follow this too. You can change it until {draftsOnSite ? 'the draft starts' : 'Week 1 locks'}.
                    </p>
                    <p className="ls-fine">
                        Don’t see what you want?{' '}
                        <a className="pool-limit__ask" href="#/feedback" target="_blank" rel="noreferrer">
                            Request it in feedback
                        </a>
                    </p>
                </div>
            )}
        </div>
    );
}
