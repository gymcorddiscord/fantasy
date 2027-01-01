import { useDeferredValue, useMemo, useState } from 'react';
import { Button, InjuryIcon, LoadingIndicator, SegmentedToggle } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { GymnastSheet } from '../components/GymnastSheet';
import { CLASSES } from '../components/PoolFilters';
import { SchoolLogo } from '../components/SchoolLogo';
import { oneOf, useKept } from '../lib/kept';
import { api, GYMNAST_SELECT, toGymnast, type Gymnast } from '../lib/api';
import { injuryParts } from '../lib/injury';
import { useLoad } from '../lib/refresh';
import { rankBySearch } from '../lib/search';
import { useSeason } from '../lib/SeasonContext';
import { supabase } from '../lib/supabase';
import '../styles/injuries.css';

interface InjuryList {
    /** Newest first. */
    gymnasts: Gymnast[];
    /** When each injury was last reported or changed, as YYYY-MM-DD. */
    dates: Record<string, string | null>;
    updated: string | null;
}

async function loadInjuries(): Promise<InjuryList> {
    // A connection that hangs should say so, not spin forever.
    const limit = AbortSignal.timeout(15_000);
    const [injured, about] = await Promise.all([
        supabase.from('gymnasts').select(GYMNAST_SELECT).neq('injury_status', 'healthy').eq('active', true).order('last_name').abortSignal(limit),
        supabase.rpc('injury_list').abortSignal(limit)
    ]);
    if (injured.error) throw injured.error;
    if (about.error) throw about.error;
    const { dates, updated } = (about.data ?? { dates: {}, updated: null }) as Omit<InjuryList, 'gymnasts'>;
    const gymnasts = (injured.data ?? [])
        .map(toGymnast)
        .sort((a, b) => (dates[b.id] ?? '').localeCompare(dates[a.id] ?? ''));
    return { gymnasts, dates, updated };
}

/** "Dec 21", with the year once it isn't this one. */
function day(iso: string, month: 'short' | 'long' = 'short') {
    const date = new Date(`${iso}T12:00:00`);
    const old = date.getFullYear() !== new Date().getFullYear();
    return new Intl.DateTimeFormat('en-US', { month, day: 'numeric', ...(old && { year: 'numeric' }) }).format(date);
}

const classOf = (g: Gymnast) => CLASSES.find((c) => c.value === g.classYear?.toUpperCase().replace(/^R-/, ''))?.short ?? '';
const isLong = (g: Gymnast) => g.injuryStatus === 'long_term';

type Show = 'all' | 'long' | 'other';

/** Everyone who's injured, for members. Injuries come from Admin and the injury sources, the same as everywhere on the site. */
export function Injuries() {
    const { season } = useSeason();
    const [list, setList] = useState<InjuryList | null>(null);
    const [failed, setFailed] = useState(false);
    const [show, setShow] = useKept<Show>('show', 'all', oneOf('all', 'long', 'other'));
    const [searchText, setSearchText] = useKept('search', '');
    const search = useDeferredValue(searchText);
    const [selected, setSelected] = useState<Gymnast | null>(null);
    const [reporting, setReporting] = useState<Gymnast | null>(null);

    useLoad(async (run) => {
        try {
            const next = await loadInjuries();
            if (run.stale) return;
            setList(next);
            setFailed(false);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setFailed(true);
        }
    }, []);

    const found = useMemo(() => rankBySearch(list?.gymnasts ?? [], search), [list, search]);
    const long = found.filter(isLong);
    const other = found.filter((g) => !isLong(g));

    if (!list) {
        return failed ? (
            <main className="page page--prose" data-load-failed>
                <h1 className="page-title">Injuries</h1>
                <p className="page-subtitle">The list couldn’t load. Check your connection and refresh the page.</p>
            </main>
        ) : (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const row = (g: Gymnast) => {
        const name = `${g.firstName} ${g.lastName}`;
        const date = list.dates[g.id];
        return (
            <li key={g.id}>
                <SchoolLogo team={g.team} size={32} />
                <div className="inj__who">
                    <button type="button" className="inj__name" onClick={() => setSelected(g)}>
                        {name} <span>{classOf(g)}</span>
                    </button>
                    <p>{injuryParts(g.injuryStatus, g.injuryNote).what || 'No details'}</p>
                </div>
                <div className="inj__end">
                    {date && <time dateTime={date}>{day(date)}</time>}
                    <button type="button" onClick={() => setReporting(g)} aria-label={`Report ${name}’s injury as wrong or out of date`}>Report</button>
                </div>
            </li>
        );
    };
    const group = (title: string, people: Gymnast[]) =>
        people.length > 0 && (
            <section className="inj__group" aria-label={title}>
                <h2>{title} <span>{people.length}</span></h2>
                <ul>{people.map(row)}</ul>
            </section>
        );

    return (
        <main className="page page--prose inj">
            <h1 className="page-title inj__title"><InjuryIcon size={22} aria-hidden="true" />Injuries</h1>
            <p className="page-subtitle">
                {list.updated && <>Last updated {day(list.updated, 'long')}. </>}
                Each date is the latest news on that injury. See something wrong or out of date? Select Report.
            </p>
            <div className="inj__tools">
                <input type="search" className="inj__search" placeholder="Search gymnasts or schools" aria-label="Search gymnasts or schools" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
                <SegmentedToggle<Show>
                    value={show}
                    onChange={setShow}
                    options={[
                        { value: 'all', label: 'All' },
                        { value: 'long', label: 'Long' },
                        { value: 'other', label: 'Short or unknown' }
                    ]}
                />
            </div>
            {show !== 'other' && group('Long term', long)}
            {show !== 'long' && group('Short term or unknown', other)}
            {(show === 'all' ? found : show === 'long' ? long : other).length === 0 && (
                <p className="inj__none" role="status">{search.trim() ? 'No matches here.' : 'Nobody is listed here right now.'}</p>
            )}
            <p className="inj__from">
                From <a href="https://collegegymnews.com/injury-updates/" target="_blank" rel="noopener noreferrer">College Gym News</a>, Gymfan95’s injury spreadsheet and Gymcord.
            </p>
            <GymnastSheet gymnast={selected} season={season} onClose={() => setSelected(null)} />
            {reporting && <ReportInjury gymnast={reporting} listed={injuryParts(reporting.injuryStatus, reporting.injuryNote).what} onClose={() => setReporting(null)} />}
        </main>
    );
}

type Problem = 'Out of date' | 'Not accurate';

/** Goes to Admin > Feedback. It never changes the list by itself, so nobody can clear or add an injury. */
function ReportInjury({ gymnast: g, listed, onClose }: { gymnast: Gymnast; listed: string; onClose: () => void }) {
    const name = `${g.firstName} ${g.lastName}`;
    const [problem, setProblem] = useState<Problem>('Out of date');
    const [details, setDetails] = useState('');
    const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
    const [error, setError] = useState('');

    async function send() {
        setStatus('sending');
        setError('');
        try {
            const on = `${isLong(g) ? 'long term' : 'short term or unknown'}${listed ? `, ${listed}` : ''}`;
            await api.submitFeedback('/injuries', `Injury report: ${name} (${g.team.shortName}), ${problem.toLowerCase()}. Listed as ${on}.${details.trim() ? `\n${details.trim().slice(0, 1000)}` : ''}`);
            setStatus('sent');
        } catch (err) {
            // 23514 is the hourly limit, which comes with its own wording.
            const { code, message } = err as { code?: string; message?: string };
            setError(code === '23514' && message ? message : 'That didn’t send. Try again in a minute.');
            setStatus('idle');
        }
    }

    if (status === 'sent') {
        return (
            <Dialog open onClose={onClose} title="Thanks, report sent" actions={<Button onClick={onClose}>Close</Button>}>
                <p className="inj__note" role="status">The people who run the site will check it before the list changes.</p>
            </Dialog>
        );
    }
    return (
        <Dialog
            open
            onClose={onClose}
            title="Report a problem"
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>Cancel</Button>
                    <Button onClick={send} disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Send report'}</Button>
                </>
            }
        >
            <div className="inj__report">
                <p className="inj__about">{name}<span>{listed || 'No details'}</span></p>
                <SegmentedToggle<Problem>
                    value={problem}
                    onChange={setProblem}
                    options={[
                        { value: 'Out of date', label: 'Out of date' },
                        { value: 'Not accurate', label: 'Not accurate' }
                    ]}
                />
                <div className="fb">
                    <div>
                        <label className="fb__label" htmlFor="injury-details">What’s different, and where did you see it?</label>
                        <textarea id="injury-details" aria-describedby="injury-hint" rows={4} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
                        <p className="fb__hint" id="injury-hint">Optional. Only share what’s already public. Your account is sent with your report.</p>
                    </div>
                </div>
                {error && <p className="inj__error" role="alert">{error}</p>}
            </div>
        </Dialog>
    );
}
