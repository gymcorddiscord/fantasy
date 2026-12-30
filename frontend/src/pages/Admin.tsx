import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, CloseIcon, Dropdown, LoadingIndicator, SearchBar, SegmentedToggle, TextField } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { api, forgetGymnastPool, Gymnast, GYMNAST_SELECT, InjuryStatus, NcaaTeam, toGymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useRefresh } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { rankSchools } from '../lib/search';
import { formatShortDate } from '../lib/season';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useToast } from '../components/Toast';
import { ClosedCard, DEFAULT_CLOSED_MESSAGE } from '../components/SiteClosed';
import { checkSiteSwitch, setSiteSwitch, useSiteSwitch } from '../lib/siteSwitch';
import { tradeErrorMessage } from '../lib/trades';
import { amISiteOwner, OwnerLeague, ownerLeagues } from '../lib/hostTools';
import { DeleteLeagueDialog } from '../components/DeleteLeague';
import { Scores } from '../components/ScoreSheet';
import '../styles/admin.css';

type Tab = 'scores' | 'meets' | 'injuries' | 'feedback' | 'site' | 'leagues';

export function Admin() {
    const [params, setParams] = useSearchParams();
    const [tab, setTab] = useState<Tab>('scores');
    const [owner, setOwner] = useState(false);
    const phone = useMediaQuery(MOBILE_QUERY);
    useEffect(() => {
        void amISiteOwner().then(setOwner);
    }, []);
    // The "Open it" link shown while the site is closed comes here, and so does the one to Meets under the scores.
    useEffect(() => {
        const to = params.get('tab');
        if (to !== 'site' && to !== 'meets') return;
        setTab(to);
        setParams({}, { replace: true });
    }, [params, setParams]);
    const tabs: { value: Tab; label: string }[] = [
        { value: 'scores', label: 'Scores' },
        { value: 'meets', label: 'Meets' },
        { value: 'injuries', label: 'Injuries' },
        { value: 'feedback', label: 'Feedback' },
        { value: 'site', label: 'Site' },
        ...(owner ? [{ value: 'leagues' as Tab, label: 'Leagues' }] : [])
    ];
    return (
        <main className="page page--wide ad">
            <header className="ad-head">
                <div>
                    <h1 className="ad-title">Admin</h1>
                    {!(tab === 'scores' && params.get('meet')) && <p className="ad-sub">Changes here affect every league.</p>}
                </div>
                {/* Six tabs don't fit beside each other on a phone. */}
                {phone ? (
                    <Dropdown options={tabs} value={tab} onChange={(v) => setTab(v as Tab)} />
                ) : (
                    <SegmentedToggle size="sm" value={tab} onChange={setTab} options={tabs} />
                )}
            </header>
            {tab === 'scores' && <Scores admin owner={owner} />}
            {tab === 'meets' && <MeetsAdmin />}
            {tab === 'injuries' && <InjuriesAdmin />}
            {tab === 'feedback' && <FeedbackAdmin />}
            {tab === 'site' && <SiteAdmin />}
            {tab === 'leagues' && <LeaguesAdmin />}
        </main>
    );
}

// ---------------------------------------------------------------- site

const MESSAGE_MAX = 240;

/** Closes the whole site for an update, and opens it again. */
function SiteAdmin() {
    const { closed, message: saved } = useSiteSwitch();
    const toast = useToast();
    const [message, setMessage] = useState(saved || DEFAULT_CLOSED_MESSAGE);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        void checkSiteSwitch();
    }, []);

    async function flip(next: boolean) {
        setBusy(true);
        const { data, error } = await supabase.rpc('set_site_closed', { p_closed: next, p_message: message });
        setBusy(false);
        setAsking(false);
        if (error) return toast(error.message, 'warning');
        setSiteSwitch(data);
        toast(!next ? 'The site is open again' : closed ? 'Message saved' : 'The site is closed to players', 'success');
    }

    return (
        <div className="ad-grid">
            <section className="ad-card">
                <h2>Under construction</h2>
                <p className="ad-site__now">{closed ? 'The site is closed. Only site admins can use it.' : 'The site is open.'}</p>
                <label className="ad-field">
                    <span>Message for players</span>
                    <textarea rows={3} maxLength={MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} />
                </label>
                <p className="ad-muted">
                    While it&rsquo;s closed, live drafts are paused and waivers and autodrafts wait. Lineups still lock at their usual time. This covers the
                    live site and the test site.
                </p>
                <div className="ad-site__buttons">
                    {closed ? (
                        <>
                            <Button disabled={busy} onClick={() => flip(false)}>
                                Open the site
                            </Button>
                            {message.trim() !== '' && message.trim() !== saved && (
                                <Button variant="tertiary" disabled={busy} onClick={() => flip(true)}>
                                    Save message
                                </Button>
                            )}
                        </>
                    ) : (
                        <Button className="btn-danger" disabled={busy || !message.trim()} onClick={() => setAsking(true)}>
                            Close the site
                        </Button>
                    )}
                </div>
            </section>
            <section className="ad-card">
                <h2>What players see</h2>
                <ClosedCard message={message} heading="p" />
            </section>
            <Dialog
                open={asking}
                onClose={() => setAsking(false)}
                title="Close the site to players?"
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setAsking(false)}>
                            Keep it open
                        </Button>
                        <Button className="btn-danger" disabled={busy} onClick={() => flip(true)}>
                            Close the site
                        </Button>
                    </>
                }
            >
                <p>Everyone sees your message until you open it again. Live drafts pause now, and a player has to tap Resume once you open it.</p>
            </Dialog>
        </div>
    );
}

// ---------------------------------------------------------------- leagues

/** Every league, for the site owner to delete one. */
function LeaguesAdmin() {
    const toast = useToast();
    const [leagues, setLeagues] = useState<OwnerLeague[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [q, setQ] = useState('');
    const [deleting, setDeleting] = useState<OwnerLeague | null>(null);

    async function load() {
        try {
            setLeagues(await ownerLeagues());
            setFailed(false);
        } catch {
            setFailed(true);
        }
    }
    useEffect(() => {
        load();
    }, []);
    useRefresh(load);

    const words = q.trim().toLowerCase();
    const found = (leagues ?? []).filter((l) => !words || l.name.toLowerCase().includes(words) || l.hostName?.toLowerCase().includes(words));
    const real = found.filter((l) => !l.testLeague);
    const tests = found.filter((l) => l.testLeague);
    const row = (l: OwnerLeague) => (
        <li key={l.id} className="ad-league">
            <span className="ad-league__text">
                <span className="ad-league__name">{l.name}</span>
                <span className="ad-muted">
                    {l.hostName ?? 'No host'} <span>· {l.teams} team{l.teams === 1 ? '' : 's'}</span> <span className="ad-league__made">{madeOn(l, leagues ?? [])}</span>
                </span>
            </span>
            {l.drafting ? (
                <span className="ad-muted">Drafting now</span>
            ) : (
                <button type="button" aria-label={`Delete ${l.name}, hosted by ${l.hostName ?? 'nobody'}, made ${madeOn(l, leagues ?? [])}`} onClick={() => setDeleting(l)}>
                    Delete
                </button>
            )}
        </li>
    );

    return (
        <section className="ad-card ad-card--list">
            <h2 className="sr-only">Leagues</h2>
            <SearchBar value={q} onChange={setQ} placeholder="League or host" />
            {failed ? (
                <p className="ad-muted">Couldn&rsquo;t load the leagues. Refresh the page to try again.</p>
            ) : leagues === null ? (
                <LoadingIndicator />
            ) : found.length === 0 ? (
                <p className="ad-muted">No leagues found.</p>
            ) : (
                <>
                    <ul className="ad-list">{real.map(row)}</ul>
                    {tests.length > 0 && (
                        <details className="ad-tests" open={words ? true : undefined}>
                            <summary>Test leagues ({tests.length})</summary>
                            <ul className="ad-list">{tests.map(row)}</ul>
                        </details>
                    )}
                </>
            )}
            {deleting && (
                <DeleteLeagueDialog
                    league={deleting}
                    teamCount={deleting.teams}
                    owner={{ ...deleting, made: madeOn(deleting, leagues ?? []) }}
                    onClose={() => setDeleting(null)}
                    onDeleted={() => {
                        toast(`${deleting.name} was deleted`, 'success');
                        setDeleting(null);
                        setLeagues((was) => was?.filter((l) => l.id !== deleting.id) ?? was);
                        load();
                    }}
                />
            )}
        </section>
    );
}

const day = (l: OwnerLeague) => new Date(l.createdAt).toDateString();

/** The year only when it isn't this one, and the time when the same person made two with the same name that day. */
function madeOn(l: OwnerLeague, all: OwnerLeague[]): string {
    const at = new Date(l.createdAt);
    const thisYear = at.getFullYear() === new Date().getFullYear();
    const twin = all.some((x) => x.id !== l.id && x.name.trim().toLowerCase() === l.name.trim().toLowerCase() && x.hostName === l.hostName && day(x) === day(l));
    return new Intl.DateTimeFormat('en-US', {
        month: 'short', day: 'numeric', ...(!thisYear && { year: 'numeric' }), ...(twin && { hour: 'numeric', minute: '2-digit' })
    }).format(at);
}

// ---------------------------------------------------------------- meets

interface Meet {
    id: number;
    date: string;
    time: string | null;
    name: string | null;
    venue: string | null;
    week: number | null;
    hostId: number | null;
    teamIds: number[];
}

function MeetsAdmin() {
    const season = useSeason();
    const toast = useToast();
    const [teams, setTeams] = useState<NcaaTeam[]>([]);
    const [school, setSchool] = useState<number | null>(null);
    const [meets, setMeets] = useState<Meet[] | null>(null);
    const [scheduled, setScheduled] = useState<Set<number>>(new Set());
    const [editing, setEditing] = useState<Meet | null>(null);
    const [deleting, setDeleting] = useState<Meet | null>(null);

    useEffect(() => {
        api.ncaaTeams().then((r) => {
            setTeams(r.teams);
            if (r.teams.length) setSchool((s) => s ?? r.teams[0].id);
        });
    }, []);

    async function load() {
        if (!school) return;
        setMeets(null);
        const { data, error } = await supabase
            .from('ncaa_meets')
            .select('id, meet_date, meet_time, name, venue, week_number, host_team_id, ncaa_meet_teams ( ncaa_team_id ), mine:ncaa_meet_teams!inner ( ncaa_team_id )')
            .eq('season_year', season.season)
            .eq('mine.ncaa_team_id', school)
            .order('meet_date');
        if (error) {
            toast(error.message, 'warning');
            setMeets([]);
            return;
        }
        setMeets(
            (data ?? []).map((m: any) => ({
                id: m.id,
                date: m.meet_date,
                time: m.meet_time,
                name: m.name,
                venue: m.venue,
                week: m.week_number,
                hostId: m.host_team_id,
                teamIds: (m.ncaa_meet_teams ?? []).map((t: any) => t.ncaa_team_id)
            }))
        );
    }

    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [school, season.season]);
    useRefresh(load);

    useEffect(() => {
        supabase
            .from('ncaa_meet_teams')
            .select('ncaa_team_id, ncaa_meets!inner(season_year)')
            .eq('ncaa_meets.season_year', season.season)
            .then(({ data }) => setScheduled(new Set((data ?? []).map((r: any) => r.ncaa_team_id))));
    }, [season.season, meets]);

    const teamName = (id: number | null) => teams.find((t) => t.id === id)?.shortName ?? '—';
    const unscheduled = teams.filter((t) => !scheduled.has(t.id));
    const byWeek = useMemo(() => {
        const m = new Map<number, Meet[]>();
        for (const x of meets ?? []) m.set(x.week ?? 0, [...(m.get(x.week ?? 0) ?? []), x]);
        return m;
    }, [meets]);

    return (
        <div className="ad-grid">
            <section className="ad-card">
                <div className="ad-card__head">
                    <h2>Schedule by school</h2>
                    {school && (
                        <Button
                            onClick={() =>
                                setEditing({ id: 0, date: '', time: null, name: null, venue: null, week: null, hostId: school, teamIds: [school] })
                            }
                        >
                            Add meet
                        </Button>
                    )}
                </div>
                <Dropdown
                    options={teams.map((t) => ({ value: String(t.id), label: `${t.shortName}${scheduled.has(t.id) ? '' : ' (no schedule)'}` }))}
                    value={school ? String(school) : ''}
                    onChange={(v) => setSchool(Number(v))}
                />
                {meets === null ? (
                    <LoadingIndicator />
                ) : meets.length === 0 ? (
                    <p className="ad-muted">
                        No {season.season} meets for {teamName(school)}. Until you add one, lineups won't show meet info for this school.
                    </p>
                ) : (
                    <ol className="ad-weeks">
                        {Array.from(byWeek.entries()).map(([wk, list]) => (
                            <li key={wk}>
                                <span className="ad-weeks__wk">{wk >= 1 ? `Week ${wk}` : 'Before Week 1 (doesn’t count)'}</span>
                                <ul>
                                    {list.map((m) => {
                                        const others = m.teamIds.filter((t) => t !== school).map(teamName);
                                        const home = m.hostId === school;
                                        return (
                                            <li key={m.id} className="ad-meet">
                                                <span className="ad-meet__date">{formatShortDate(m.date)}</span>
                                                <span className={`ad-meet__ha ad-meet__ha--${home ? 'home' : m.hostId ? 'away' : 'neutral'}`}>
                                                    {home ? 'Home' : m.hostId ? 'Away' : 'Neutral'}
                                                </span>
                                                <span className="ad-meet__who">
                                                    {others.length ? `${home || !m.hostId ? 'vs' : '@'} ${others.join(', ')}` : 'Exhibition'}
                                                    {m.name && <span className="ad-muted"> · {m.name}</span>}
                                                </span>
                                                <span className="ad-meet__acts">
                                                    <button type="button" onClick={() => setEditing(m)}>
                                                        Edit
                                                    </button>
                                                    <button type="button" className="ad-danger" onClick={() => setDeleting(m)}>
                                                        Delete
                                                    </button>
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </li>
                        ))}
                    </ol>
                )}
                {meets && meets.length > 0 && (
                    <p className="ad-muted">
                        Lineups show “bye week” for {teamName(school)} in:{' '}
                        {Array.from({ length: season.lastWeek }, (_, i) => i + 1)
                            .filter((w) => !byWeek.has(w))
                            .map((w) => `Week ${w}`)
                            .join(', ') || 'no weeks'}
                        .
                    </p>
                )}
            </section>

            <section className="ad-card">
                <h2>Schools with no {season.season} schedule</h2>
                <p className="ad-muted">{unscheduled.length} schools. Tap one to add its meets.</p>
                <ul className="ad-chips">
                    {unscheduled.map((t) => (
                        <li key={t.id}>
                            <button type="button" onClick={() => setSchool(t.id)}>
                                {t.shortName}
                            </button>
                        </li>
                    ))}
                </ul>
            </section>

            {editing && (
                <MeetDialog
                    meet={editing}
                    teams={teams}
                    seasonYear={season.season}
                    onClose={() => setEditing(null)}
                    onSaved={() => {
                        setEditing(null);
                        toast('Meet saved', 'success');
                        load();
                    }}
                />
            )}
            <Dialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                title="Delete this meet?"
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setDeleting(null)}>
                            Keep it
                        </Button>
                        <Button
                            className="btn-danger"
                            onClick={async () => {
                                if (!deleting) return;
                                const { error } = await supabase.rpc('admin_delete_meet', { p_meet: deleting.id });
                                if (error) toast(error.message, 'warning');
                                else toast('Meet deleted');
                                setDeleting(null);
                                load();
                            }}
                        >
                            Delete meet
                        </Button>
                    </>
                }
            >
                <p>
                    {deleting && `${formatShortDate(deleting.date)}: ${deleting.teamIds.map(teamName).join(', ')}.`} Every school in it loses this meet,
                    and their gymnasts may show a bye week.
                </p>
            </Dialog>
        </div>
    );
}

function MeetDialog({ meet, teams, seasonYear, onClose, onSaved }: { meet: Meet; teams: NcaaTeam[]; seasonYear: number; onClose: () => void; onSaved: () => void }) {
    const [date, setDate] = useState(meet.date);
    const [time, setTime] = useState(meet.time ?? '');
    const [name, setName] = useState(meet.name ?? '');
    const [venue, setVenue] = useState(meet.venue ?? '');
    const [hostId, setHostId] = useState<number | null>(meet.hostId);
    const [teamIds, setTeamIds] = useState<number[]>(meet.teamIds);
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const matches = q.trim()
        ? rankSchools(teams.filter((t) => !teamIds.includes(t.id)), q).slice(0, 8)
        : [];

    async function save() {
        setBusy(true);
        setError(null);
        const { error: e } = await supabase.rpc('admin_save_meet', {
            p_meet: {
                id: meet.id || null,
                season_year: seasonYear,
                meet_date: date,
                meet_time: time || null,
                name: name || null,
                venue: venue || null,
                host_team_id: hostId && teamIds.includes(hostId) ? hostId : null,
                team_ids: teamIds
            }
        });
        if (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        } else onSaved();
    }

    return (
        <Dialog
            open
            size="lg"
            onClose={onClose}
            title={meet.id ? 'Edit meet' : 'Add meet'}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={busy || !date || teamIds.length === 0} onClick={save}>
                        {busy ? 'Saving' : 'Save meet'}
                    </Button>
                </>
            }
        >
            <div className="ad-form">
                <label className="ad-field">
                    <span>Date</span>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
                <label className="ad-field">
                    <span>Time (optional, ET)</span>
                    <input type="text" value={time} placeholder="7:00 PM" onChange={(e) => setTime(e.target.value)} />
                </label>
                <TextField label="Meet name (optional)" value={name} onChange={setName} />
                <TextField label="Venue (optional)" value={venue} onChange={setVenue} />
                <div className="ad-field ad-field--wide">
                    <span>Schools competing. Tap one to make it the host.</span>
                    <ul className="ad-chips">
                        {teamIds.map((id) => {
                            const t = teams.find((x) => x.id === id);
                            return (
                                <li key={id}>
                                    <button type="button" className={hostId === id ? 'on' : ''} onClick={() => setHostId(hostId === id ? null : id)}>
                                        {t?.shortName ?? id}
                                        {hostId === id && ' · host'}
                                    </button>
                                    <button type="button" aria-label={`Remove ${t?.shortName}`} onClick={() => setTeamIds(teamIds.filter((x) => x !== id))}>
                                        <CloseIcon size={18} />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    <SearchBar value={q} onChange={setQ} placeholder="Add a school" />
                    {matches.length > 0 && (
                        <ul className="ad-chips">
                            {matches.map((t) => (
                                <li key={t.id}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setTeamIds([...teamIds, t.id]);
                                            setQ('');
                                        }}
                                    >
                                        + {t.shortName}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <p className="ad-muted">No host means a neutral site. Weeks run Friday to Thursday.</p>
                </div>
                {error && <p className="tr-error">{error}</p>}
            </div>
        </Dialog>
    );
}

// ---------------------------------------------------------------- injuries

const INJURY_LABEL: Record<InjuryStatus, string> = { healthy: 'Healthy', short_term: 'Short term', long_term: 'Out long term' };

function InjuriesAdmin() {
    const toast = useToast();
    const [injured, setInjured] = useState<Gymnast[] | null>(null);
    const [q, setQ] = useState('');
    const [results, setResults] = useState<Gymnast[]>([]);
    const [editing, setEditing] = useState<Gymnast | null>(null);

    async function loadInjured() {
        const { data } = await supabase.from('gymnasts').select(GYMNAST_SELECT).neq('injury_status', 'healthy').eq('active', true).order('last_name');
        setInjured((data ?? []).map(toGymnast));
    }
    useEffect(() => {
        loadInjured();
    }, []);
    useEffect(() => {
        if (q.trim().length < 2) {
            setResults([]);
            return;
        }
        const id = window.setTimeout(() => {
            api.gymnasts({ search: q.trim() }).then((r) => setResults(r.gymnasts.slice(0, 12)));
        }, 250);
        return () => window.clearTimeout(id);
    }, [q]);

    const row = (g: Gymnast) => (
        <li key={g.id} className="ad-inj">
            <span className="ad-inj__name">
                {g.firstName} {g.lastName}
                <span className="ad-muted"> · {g.team.shortName}</span>
                {g.injuryNote && <span className="ad-inj__note">{g.injuryNote}</span>}
            </span>
            <span className={`ad-inj__status ad-inj__status--${g.injuryStatus ?? 'healthy'}`}>{INJURY_LABEL[(g.injuryStatus ?? 'healthy') as InjuryStatus]}</span>
            <button type="button" onClick={() => setEditing(g)}>
                Change
            </button>
        </li>
    );

    return (
        <div className="ad-grid">
            <section className="ad-card">
                <h2>Find a gymnast</h2>
                <SearchBar value={q} onChange={setQ} placeholder="Name or school" />
                <ul className="ad-list">{results.map(row)}</ul>
            </section>
            <section className="ad-card">
                <h2>Currently injured</h2>
                {injured === null ? <LoadingIndicator /> : injured.length === 0 ? <p className="ad-muted">Nobody is marked injured.</p> : <ul className="ad-list">{injured.map(row)}</ul>}
                <p className="ad-muted">Lineups show an injury icon, and warn players who put an injured gymnast up.</p>
            </section>
            {editing && (
                <InjuryDialog
                    gymnast={editing}
                    onClose={() => setEditing(null)}
                    onSaved={() => {
                        setEditing(null);
                        toast('Injury status saved', 'success');
                        loadInjured();
                        setQ((x) => x + '');
                    }}
                />
            )}
        </div>
    );
}

function InjuryDialog({ gymnast, onClose, onSaved }: { gymnast: Gymnast; onClose: () => void; onSaved: () => void }) {
    const [status, setStatus] = useState<InjuryStatus>((gymnast.injuryStatus ?? 'healthy') as InjuryStatus);
    const [note, setNote] = useState(gymnast.injuryNote ?? '');
    const [error, setError] = useState<string | null>(null);
    return (
        <Dialog
            open
            onClose={onClose}
            title={`${gymnast.firstName} ${gymnast.lastName}`}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        onClick={async () => {
                            const { error: e } = await supabase.rpc('admin_set_injury', { p_gymnast: gymnast.id, p_status: status, p_note: note });
                            if (e) setError(e.message);
                            else {
                                forgetGymnastPool();
                                onSaved();
                            }
                        }}
                    >
                        Save
                    </Button>
                </>
            }
        >
            <div className="ad-form ad-form--one">
                <SegmentedToggle
                    size="sm"
                    value={status}
                    onChange={setStatus}
                    options={(Object.keys(INJURY_LABEL) as InjuryStatus[]).map((k) => ({ value: k, label: INJURY_LABEL[k] }))}
                />
                {status !== 'healthy' && <TextField label="Note (e.g. Achilles, out for season)" value={note} onChange={setNote} />}
                {error && <p className="tr-error">{error}</p>}
            </div>
        </Dialog>
    );
}

// ---------------------------------------------------------------- feedback

interface FeedbackRow {
    id: number;
    page: string;
    message: string;
    status: string;
    createdAt: string;
}

function FeedbackAdmin() {
    const [rows, setRows] = useState<FeedbackRow[] | null>(null);
    const [show, setShow] = useState<'new' | 'all'>('new');
    async function load() {
        let qb = supabase.from('feedback').select('id, page_path, message, status, created_at').order('created_at', { ascending: false }).limit(200);
        if (show === 'new') qb = qb.eq('status', 'new');
        const { data } = await qb;
        setRows((data ?? []).map((r: any) => ({ id: r.id, page: r.page_path, message: r.message, status: r.status, createdAt: r.created_at })));
    }
    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [show]);
    useRefresh(load);
    const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
    return (
        <section className="ad-card">
            <div className="ad-card__head">
                <h2>Feedback</h2>
                <SegmentedToggle
                    size="sm"
                    value={show}
                    onChange={setShow}
                    options={[
                        { value: 'new' as const, label: 'New' },
                        { value: 'all' as const, label: 'All' }
                    ]}
                />
            </div>
            {rows === null ? (
                <LoadingIndicator />
            ) : rows.length === 0 ? (
                <p className="ad-muted">{show === 'new' ? 'No new feedback.' : 'No feedback yet.'}</p>
            ) : (
                <ul className="ad-list">
                    {rows.map((r) => (
                        <li key={r.id} className="ad-fb">
                            <div className="ad-fb__meta">
                                <span>{fmt.format(new Date(r.createdAt))}</span>
                                <code>{r.page}</code>
                                {r.status !== 'new' && <span className="ad-muted">· {r.status === 'done' ? 'Handled' : r.status}</span>}
                            </div>
                            <p className="ad-fb__msg">{r.message}</p>
                            {r.status === 'new' && (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        await supabase.from('feedback').update({ status: 'done' }).eq('id', r.id);
                                        load();
                                    }}
                                >
                                    Mark handled
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
