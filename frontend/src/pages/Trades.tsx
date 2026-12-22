import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Dialog, Dropdown, LoadingIndicator, SearchBar, SegmentedToggle, TextField } from 'gymcord-design-system';
import { api, Gymnast, LeagueMembership } from '../lib/api';
import { draftWhen, isPreDraft } from '../lib/predraft';
import { useAuth } from '../lib/AuthContext';
import { useSeason } from '../lib/SeasonContext';
import { effectiveWeek, formatCountdown, formatLock, formatWhen, lockAt } from '../lib/season';
import { EVENT_SHORT, EVENTS, Event, fmtScore, ordinal } from '../lib/lineups';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import {
    cancelClaim,
    commissionerMove,
    fetchHistory,
    fetchMyClaims,
    fileClaim,
    lastWaiverRun,
    LastRun,
    nextWaiverRun,
    pendingCounts,
    processWaiversNow,
    reorderClaims,
    RosterMove,
    Transaction,
    TxKind,
    tradeErrorMessage,
    tradeRulesSummary,
    updateClaim,
    waiverBaseOrder,
    WaiverClaim,
    fetchMyRequests,
    fetchPendingRequests,
    TradeRequest,
    tradeRequestsOpen,
    fetchContributions,
    sortForDrop
} from '../lib/trades';

/** Points each of my gymnasts has scored for my team this season (for drop pickers). */
export const ContribContext = createContext<Map<number, number>>(new Map());
import { RequestDialog, RequestsPanel, ReviewQueue } from './TradeRequests';
import { SchoolLogo } from '../components/SchoolLogo';
import { TeamBadge } from '../components/TeamBadge';
import { useToast } from '../components/Toast';
import { GymnastSheet } from '../components/GymnastSheet';
import '../styles/trades.css';
import { withHostOverride } from '../lib/hostOverride';
import { rankBySearch } from '../lib/search';

type Tab = 'waivers' | 'requests' | 'history' | 'commish';
type EventPick = 'all' | Event;

const PRIORITY_NOTE: Record<string, string> = {
    reverse_snake: 'The order flips every round.',
    reverse_rotating: 'Whoever picks first moves to the back after each round.',
    reverse_fixed: 'The order stays the same every round.'
};

function gymnastAvg(g: Gymnast, event: EventPick): number | null {
    if (event === 'all') return g.seasonAverage ?? null;
    return g.eventAverages[event] ?? null;
}

export function GymnastLine({ g, event = 'all', onOpen, showPts }: { g: Gymnast; event?: EventPick; onOpen?: (g: Gymnast) => void; showPts?: boolean }) {
    const contrib = useContext(ContribContext);
    const pts = showPts ? contrib.get(g.id) ?? 0 : null;
    const avg = gymnastAvg(g, event);
    const events = EVENTS.filter((e) => g.events[e]).map((e) => EVENT_SHORT[e]);
    // All-arounders (and multi-event gymnasts) show each event's average, not one blended number.
    const evScores = (g.events.allAround ? EVENTS : EVENTS.filter((e) => g.events[e])).map((e) => [e, g.eventAverages[e]] as const);
    return (
        <span className="tr-g">
            <SchoolLogo team={g.team} size={26} />
            <span className="tr-g__text">
                {onOpen ? (
                    <button type="button" className="tr-g__name tr-linkish" onClick={() => onOpen(g)}>
                        {g.firstName} {g.lastName}
                    </button>
                ) : (
                    <span className="tr-g__name">
                        {g.firstName} {g.lastName}
                    </span>
                )}
                <span className="tr-g__sub">
                    {g.team.shortName}
                    {event !== 'all' && events.length > 0 && ` · ${events.length === 4 ? 'AA' : events.join(' ')}`}
                    {event === 'all' && g.events.allAround && ' · AA'}
                    {pts != null && <span className="tr-pts"> · {`${pts > 0 ? fmtScore(pts) : '0'} pts counted for you`}</span>}
                    {g.injuryStatus && g.injuryStatus !== 'healthy' && <span className="tr-inj"> · injured</span>}
                </span>
            </span>
            {event === 'all' && evScores.length > 0 ? (
                <span className="tr-g__evs" aria-label="Event averages">
                    {evScores.map(([e, v]) => (
                        <span key={e} className="tr-g__ev">
                            <span className="tr-g__evk">{EVENT_SHORT[e]}</span>
                            <span className="tr-g__evv">{v == null ? '–' : fmtScore(v)}</span>
                        </span>
                    ))}
                </span>
            ) : (
                avg != null && <span className="tr-g__avg">{fmtScore(avg)}</span>
            )}
        </span>
    );
}

export function Trades() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const season = useSeason();
    const toast = useToast();
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [teams, setTeams] = useState<LeagueTeam[]>([]);
    const [myRoster, setMyRoster] = useState<Gymnast[]>([]);
    const [rostered, setRostered] = useState<Map<number, number>>(new Map());
    const [claims, setClaims] = useState<{ pending: WaiverClaim[]; recent: WaiverClaim[] }>({ pending: [], recent: [] });
    const [order, setOrder] = useState<number[]>([]);
    const [nextRun, setNextRun] = useState<Date | null>(null);
    const [history, setHistory] = useState<Transaction[]>([]);
    const [loading, setLoading] = useState(true);
    const [tab, setTab] = useState<Tab>('waivers');
    const [claimOpen, setClaimOpen] = useState(false);
    const [requests, setRequests] = useState<TradeRequest[]>([]);
    const [queue, setQueue] = useState<TradeRequest[]>([]);
    const [requestOpen, setRequestOpen] = useState(false);
    const [contrib, setContrib] = useState<Map<number, number>>(new Map());
    const seasonYear = season.season;
    const [sheet, setSheet] = useState<Gymnast | null>(null);

    const isCommish = withHostOverride(membership?.id, Boolean(membership && user && (membership.league.commissionerId === user.id || user.role === 'admin')));
    const rostersLocked = season.phase !== 'preseason';

    const reload = useCallback(async (m: LeagueMembership, commish: boolean) => {
        const reqOpen = tradeRequestsOpen(m.league);
        const [t, roster, leagueRoster, c, o, nr, h, mine, q, contrib] = await Promise.all([
            fetchLeagueTeams(m.leagueId),
            api.rosterForMember(m.id),
            api.rosterForLeague(m.leagueId),
            m.league.tradeMode === 'waiver' ? fetchMyClaims(m.id) : Promise.resolve({ pending: [], recent: [] }),
            m.league.tradeMode === 'waiver' ? waiverBaseOrder(m.leagueId) : Promise.resolve([] as number[]),
            m.league.tradeMode === 'waiver' ? nextWaiverRun(m.leagueId) : Promise.resolve(null),
            fetchHistory(m.leagueId),
            reqOpen ? fetchMyRequests(m.id) : Promise.resolve([] as TradeRequest[]),
            reqOpen && commish ? fetchPendingRequests(m.leagueId) : Promise.resolve([] as TradeRequest[]),
            fetchContributions(m.id, seasonYear).catch(() => new Map<number, number>())
        ]);
        setContrib(contrib);
        setRequests(mine);
        setQueue(q);
        setTeams(t);
        setMyRoster(sortForDrop(roster.map((r) => r.gymnast), contrib));
        setRostered(new Map(leagueRoster.map((r) => [r.gymnastId, r.leagueMemberId])));
        setClaims(c);
        setOrder(o);
        setNextRun(nr);
        setHistory(h);
    }, []);

    useEffect(() => {
        if (!membershipId) return;
        let cancelled = false;
        setLoading(true);
        (async () => {
            const m = await api.getMembershipById(Number(membershipId));
            if (cancelled) return;
            if (!m) {
                navigate('/home');
                return;
            }
            setMembership(m);
            if (m.league.tradeMode !== 'waiver' && tradeRequestsOpen(m.league)) setTab('requests');
            if (!m.isPlaying) setTab('commish');
            try {
                await reload(m, withHostOverride(m.id, Boolean(user && (m.league.commissionerId === user.id || user.role === 'admin'))));
            } catch (e) {
                toast(tradeErrorMessage(e), 'warning');
            }
            if (!cancelled) setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const league = membership.league;
    const teamById = new Map(teams.map((t) => [t.memberId, t]));
    const refresh = () => reload(membership, isCommish).catch((e) => toast(tradeErrorMessage(e), 'warning'));
    const reqOpen = tradeRequestsOpen(league);
    const isWaiver = league.tradeMode === 'waiver';

    // A host who isn't playing has no team, so only History and the League host tab apply.
    const playing = membership.isPlaying;
    const tabs = [
        ...(playing && (isWaiver || !reqOpen) ? [{ value: 'waivers' as Tab, label: isWaiver ? 'Waiver wire' : 'Trades' }] : []),
        ...(playing && reqOpen ? [{ value: 'requests' as Tab, label: isWaiver ? 'Injury trades' : 'Requests' }] : []),
        { value: 'history' as Tab, label: 'History' },
        ...(isCommish ? [{ value: 'commish' as Tab, label: queue.length ? `League host (${queue.length})` : 'League host' }] : [])
    ];

    const preseasonCard = (
        <section className="tr-card tr-empty">
            <span className="tr-kicker">Preseason</span>
            <h2>Trades open when the season starts</h2>
            {isPreDraft(league) ? (
                <p>
                    {draftWhen(league, season.now)} Waiver claims and injury trades start once Week 1 locks on {formatLock(lockAt(season.season, 1))}.
                </p>
            ) : (
                <p>
                    Waiver claims and injury trades start once Week 1 locks on {formatLock(lockAt(season.season, 1))}. Until then, add and drop
                    gymnasts from your roster page. It's first come, first served.
                </p>
            )}
            <Link to={`/leagues/${membership.id}`} className="tr-cta">
                {isPreDraft(league) ? 'Build my draft list' : 'Go to my roster'}
            </Link>
        </section>
    );

    return (
        <ContribContext.Provider value={contrib}>
        <main className="page page--wide tr">
            <header className="tr-head">
                <div>
                    <h1 className="tr-title">Trades</h1>
                    <p className="tr-meta">
                        {league.name} · {isWaiver ? 'Waiver wire' : 'Host-approved trades'}
                    </p>
                </div>
                <div className="tr-tabs">
                    <SegmentedToggle size="sm" value={tab} onChange={setTab} options={tabs} />
                </div>
            </header>

            <p className="tr-rules-line">
                {tradeRulesSummary(league)}
                {league.otherTradeRules && (
                    <>
                        <br />
                        <span className="tr-rules-line__house">Host's notes: {league.otherTradeRules}</span>
                    </>
                )}
            </p>

            {!rostersLocked && (tab === 'history' || tab === 'commish') && (
                <p className="tr-preseason-note" role="status">
                    No trades until the season starts. They open when Week 1 locks on {formatLock(lockAt(season.season, 1))}.
                </p>
            )}

            {tab === 'waivers' &&
                (league.tradeMode !== 'waiver' ? (
                    <section className="tr-card tr-empty">
                        <h2>Trading is off in this league</h2>
                        <p>
                            Rosters stay as drafted all season. If a gymnast is hurt or something needs fixing, ask{' '}
                            {isCommish ? 'yourself, the league host,' : 'your league host'} to make a roster move. Every move shows up in History.
                        </p>
                        {league.lateRosterAdds && <p>Your league allows adding gymnasts to fill open roster spots from your roster page.</p>}
                    </section>
                ) : !rostersLocked ? (
                    preseasonCard
                ) : (
                    <WaiverPanel
                        membership={membership}
                        claims={claims}
                        order={order}
                        teamById={teamById}
                        nextRun={nextRun}
                        now={season.now}
                        onNew={() => setClaimOpen(true)}
                        onChanged={refresh}
                        onOpen={setSheet}
                        myRoster={myRoster}
                    />
                ))}

            {tab === 'requests' && reqOpen && !rostersLocked && preseasonCard}
            {tab === 'requests' && reqOpen && rostersLocked && (
                <RequestsPanel
                    membership={membership}
                    requests={requests}
                    isCommish={isCommish}
                    onNew={() => setRequestOpen(true)}
                    onChanged={refresh}
                    onOpen={setSheet}
                />
            )}

            {tab === 'history' && <HistoryPanel history={history} teamById={teamById} myMemberId={membership.id} />}

            {tab === 'commish' && isCommish && (
                <CommishPanel membership={membership} teams={teams} rostered={rostered} onChanged={refresh}>
                    {reqOpen && <ReviewQueue requests={queue} teamById={teamById} onChanged={refresh} />}
                </CommishPanel>
            )}

            {claimOpen && (
                <ClaimDialog
                    membership={membership}
                    myRoster={myRoster}
                    rostered={rostered}
                    nextRank={claims.pending.length + 1}
                    onClose={() => setClaimOpen(false)}
                    onFiled={() => {
                        setClaimOpen(false);
                        toast('Claim filed', 'success');
                        refresh();
                    }}
                />
            )}
            {requestOpen && (
                <RequestDialog
                    membership={membership}
                    myRoster={myRoster}
                    rostered={rostered}
                    onClose={() => setRequestOpen(false)}
                    onSent={() => {
                        setRequestOpen(false);
                        toast('Sent to your league host', 'success');
                        refresh();
                    }}
                />
            )}
            <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />
        </main>
        </ContribContext.Provider>
    );
}

// ---------------------------------------------------------------------------

function WaiverPanel({
    membership,
    claims,
    order,
    teamById,
    nextRun,
    now,
    onNew,
    onChanged,
    onOpen,
    myRoster
}: {
    membership: LeagueMembership;
    claims: { pending: WaiverClaim[]; recent: WaiverClaim[] };
    order: number[];
    teamById: Map<number, LeagueTeam>;
    nextRun: Date | null;
    now: Date;
    onNew: () => void;
    onChanged: () => void;
    onOpen: (g: Gymnast) => void;
    myRoster: Gymnast[];
}) {
    const toast = useToast();
    const [busy, setBusy] = useState<number | null>(null);
    const [editing, setEditing] = useState<WaiverClaim | null>(null);
    const myPos = order.indexOf(membership.id);
    const pending = claims.pending;

    async function move(i: number, dir: -1 | 1) {
        const j = i + dir;
        if (j < 0 || j >= pending.length) return;
        const ids = pending.map((c) => c.id);
        [ids[i], ids[j]] = [ids[j], ids[i]];
        setBusy(pending[i].id);
        try {
            await reorderClaims(ids);
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusy(null);
        }
    }

    async function cancel(c: WaiverClaim) {
        setBusy(c.id);
        try {
            await cancelClaim(c.id);
            toast('Claim cancelled');
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusy(null);
        }
    }

    return (
        <div className="tr-grid">
            <section className="tr-card tr-clock">
                <span className="tr-kicker">Next waivers</span>
                {nextRun ? (
                    <>
                        <span className="tr-clock__when">{formatLock(nextRun)}</span>
                        <span className="tr-clock__left">in {formatCountdown(nextRun.getTime() - now.getTime())}</span>
                    </>
                ) : (
                    <span className="tr-clock__when">Not scheduled</span>
                )}
                <div className="tr-order" aria-label="Waiver order, round 1">
                    {order.map((id, i) => {
                        const t = teamById.get(id);
                        return (
                            <span key={id} className={`tr-order__chip${id === membership.id ? ' tr-order__chip--you' : ''}`} title={t?.teamName}>
                                <span className="tr-order__n">{i + 1}</span>
                                <TeamBadge color1={t?.color1 ?? null} color2={t?.color2 ?? null} size="sm" />
                                <span className="tr-order__name">{id === membership.id ? 'You' : t?.teamName}</span>
                            </span>
                        );
                    })}
                </div>
                <p className="tr-fine">
                    {myPos >= 0 ? `You're ${ordinal(myPos + 1)} in line. ` : ''}
                    If two teams claim the same gymnast, the team higher in line gets her.{' '}
                    {PRIORITY_NOTE[membership.league.waiverPriority ?? 'reverse_fixed']} Each team can win one claim per round, starting with
                    the one you ranked first.
                </p>
            </section>

            <section className="tr-card tr-claims">
                <div className="tr-card__head">
                    <div>
                        <h2>Your claims</h2>
                        <p className="tr-fine">
                            A claim is your request to add a gymnast from the draft pool, and drop someone if your roster is full. Nothing happens until
                            waivers run.
                        </p>
                        {nextRun && <p className="tr-fine tr-eff">Wins count from Week {effectiveWeek(nextRun)}</p>}
                    </div>
                    <Button onClick={onNew}>New claim</Button>
                </div>
                {pending.length === 0 ? (
                    <p className="tr-muted">
                        You haven't made any claims yet. Tap New claim to pick a gymnast you want from the draft pool. Other teams can't see your claims.
                    </p>
                ) : (
                    <ol className="tr-claim-list">
                        {pending.map((c, i) => (
                            <li key={c.id} className="tr-claim">
                                <span className="tr-claim__rank" aria-label={`Choice ${i + 1}`}>
                                    {i + 1}
                                </span>
                                <div className="tr-claim__body">
                                    <div className="tr-claim__row tr-claim__row--add">
                                        <span className="tr-sign tr-sign--add" aria-label="Add">
                                            +
                                        </span>
                                        <GymnastLine g={c.add} onOpen={onOpen} />
                                    </div>
                                    <div className="tr-claim__row tr-claim__row--drop">
                                        <span className="tr-sign tr-sign--drop" aria-label="Drop">
                                            −
                                        </span>
                                        {c.drop ? <GymnastLine g={c.drop} onOpen={onOpen} /> : <span className="tr-muted">Open roster spot</span>}
                                    </div>
                                </div>
                                <div className="tr-claim__actions">
                                    <button type="button" className="tr-icon-btn" disabled={i === 0 || busy !== null} onClick={() => move(i, -1)} aria-label="Move up">
                                        ↑
                                    </button>
                                    <button
                                        type="button"
                                        className="tr-icon-btn"
                                        disabled={i === pending.length - 1 || busy !== null}
                                        onClick={() => move(i, 1)}
                                        aria-label="Move down"
                                    >
                                        ↓
                                    </button>
                                    <button type="button" className="tr-text-btn" disabled={busy !== null} onClick={() => setEditing(c)}>
                                        Change drop
                                    </button>
                                    <button type="button" className="tr-text-btn tr-text-btn--danger" disabled={busy !== null} onClick={() => cancel(c)}>
                                        Cancel
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ol>
                )}
            </section>

            {claims.recent.length > 0 && (
                <section className="tr-card">
                    <h2 className="tr-h2">Recent results</h2>
                    <ul className="tr-results">
                        {claims.recent.map((c) => (
                            <li key={c.id}>
                                <span className={`tr-chip tr-chip--${c.status}`}>{c.status === 'won' ? 'Won' : c.status === 'lost' ? 'Lost' : "Didn't run"}</span>
                                <span>
                                    Add {c.add.firstName} {c.add.lastName}
                                    {c.drop && <span className="tr-muted"> · drop {c.drop.firstName} {c.drop.lastName}</span>}
                                </span>
                                {c.status === 'won' ? (
                                    <span className="tr-muted tr-results__why">Counts from Week {effectiveWeek(c.updatedAt)}</span>
                                ) : (
                                    c.resultNote && <span className="tr-muted tr-results__why">{c.resultNote}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {editing && (
                <DropPicker
                    title={`Drop for ${editing.add.firstName} ${editing.add.lastName}`}
                    roster={myRoster}
                    rosterSize={membership.league.rosterSize}
                    value={editing.drop?.id ?? null}
                    onClose={() => setEditing(null)}
                    onPick={async (dropId) => {
                        try {
                            await updateClaim(editing.id, { drop_gymnast_id: dropId });
                            setEditing(null);
                            toast('Claim updated', 'success');
                            onChanged();
                        } catch (e) {
                            toast(tradeErrorMessage(e), 'warning');
                        }
                    }}
                />
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------

function useFreeAgents(rostered: Map<number, number>, pool?: Gymnast[]) {
    const [all, setAll] = useState<Gymnast[] | null>(pool ?? null);
    useEffect(() => {
        if (pool) return;
        let cancelled = false;
        api.gymnasts({}).then((r) => {
            if (!cancelled) setAll(r.gymnasts);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    return useMemo(() => (all ? all.filter((g) => !rostered.has(g.id)) : null), [all, rostered]);
}

export function FreeAgentPicker({
    rostered,
    selected,
    onToggle,
    multi,
    pool
}: {
    rostered: Map<number, number>;
    selected: Set<number>;
    onToggle: (g: Gymnast) => void;
    multi?: boolean;
    /** Every active gymnast, when the page has already loaded them. */
    pool?: Gymnast[];
}) {
    const free = useFreeAgents(rostered, pool);
    const [q, setQ] = useState('');
    const [event, setEvent] = useState<EventPick>('all');
    const [limit, setLimit] = useState(60);
    useEffect(() => setLimit(60), [q, event]);
    const matches = useMemo(() => {
        if (!free) return [];
        const term = q.trim();
        // Best text match first when searching; season average breaks ties (and orders everything otherwise).
        return rankBySearch(
            free.filter((g) => (event === 'all' ? true : g.events[event])),
            term,
            (a, b) => (gymnastAvg(b, event) ?? 0) - (gymnastAvg(a, event) ?? 0)
        );
    }, [free, q, event]);
    const list = matches.slice(0, limit);

    return (
        <div className="tr-fa">
            <div className="tr-fa__filters">
                <SearchBar value={q} onChange={setQ} placeholder="Search the draft pool or schools" />
                <SegmentedToggle
                    size="sm"
                    value={event}
                    onChange={setEvent}
                    options={[{ value: 'all' as EventPick, label: 'All' }, ...EVENTS.map((e) => ({ value: e as EventPick, label: EVENT_SHORT[e] }))]}
                />
            </div>
            {!free ? (
                <div className="tr-fa__loading">
                    <LoadingIndicator />
                </div>
            ) : list.length === 0 ? (
                <p className="tr-muted">No one in the draft pool matches.</p>
            ) : (
                <ul className="tr-pick-list" role={multi ? 'group' : 'listbox'}>
                    {list.map((g) => {
                        const on = selected.has(g.id);
                        return (
                            <li key={g.id}>
                                <button
                                    type="button"
                                    className={`tr-pick${on ? ' tr-pick--on' : ''}`}
                                    aria-pressed={on}
                                    onClick={() => onToggle(g)}
                                >
                                    <span className={`tr-pick__mark${multi ? ' tr-pick__mark--box' : ''}`} aria-hidden="true" />
                                    <GymnastLine g={g} event={event} />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {matches.length > list.length && (
                <button type="button" className="tr-more" onClick={() => setLimit((n) => n + 60)}>
                    Show more ({matches.length - list.length} left)
                </button>
            )}
            <p className="tr-fine">Sorted by {event === 'all' ? 'season average' : `${EVENT_SHORT[event]} average`}.</p>
        </div>
    );
}

function DropPicker({
    title,
    roster,
    rosterSize,
    value,
    onPick,
    onClose
}: {
    title: string;
    roster: Gymnast[];
    rosterSize: number;
    value: number | null;
    onPick: (id: number | null) => void;
    onClose: () => void;
}) {
    const [pick, setPick] = useState<number | null>(value);
    const canSkip = roster.length < rosterSize;
    return (
        <Dialog
            open
            onClose={onClose}
            title={title}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Back
                    </Button>
                    <Button disabled={pick === null && !canSkip} onClick={() => onPick(pick)}>
                        Save
                    </Button>
                </>
            }
        >
            <DropList roster={roster} canSkip={canSkip} value={pick} onChange={setPick} />
        </Dialog>
    );
}

function DropList({ roster, canSkip, value, onChange }: { roster: Gymnast[]; canSkip: boolean; value: number | null; onChange: (id: number | null) => void }) {
    const sorted = roster; // already in drop order: fewest points for this team first
    return (
        <ul className="tr-pick-list" role="listbox">
            {canSkip && (
                <li>
                    <button type="button" className={`tr-pick${value === null ? ' tr-pick--on' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>
                        <span className="tr-pick__mark" aria-hidden="true" />
                        <span className="tr-g__name">Nobody, I have an open spot</span>
                    </button>
                </li>
            )}
            {sorted.map((g) => (
                <li key={g.id}>
                    <button type="button" className={`tr-pick${value === g.id ? ' tr-pick--on tr-pick--drop' : ''}`} aria-pressed={value === g.id} onClick={() => onChange(g.id)}>
                        <span className="tr-pick__mark" aria-hidden="true" />
                        <GymnastLine g={g} showPts />
                    </button>
                </li>
            ))}
        </ul>
    );
}

function ClaimDialog({
    membership,
    myRoster,
    rostered,
    nextRank,
    onClose,
    onFiled
}: {
    membership: LeagueMembership;
    myRoster: Gymnast[];
    rostered: Map<number, number>;
    nextRank: number;
    onClose: () => void;
    onFiled: () => void;
}) {
    const [step, setStep] = useState<1 | 2>(1);
    const [add, setAdd] = useState<Gymnast | null>(null);
    const [drop, setDrop] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const canSkip = myRoster.length < membership.league.rosterSize;
    const dropG = myRoster.find((g) => g.id === drop) ?? null;

    async function submit() {
        if (!add) return;
        setBusy(true);
        setError(null);
        try {
            await fileClaim(membership.leagueId, membership.id, add.id, drop, nextRank);
            onFiled();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    return (
        <Dialog
            open
            size="lg"
            onClose={onClose}
            title={step === 1 ? 'Who do you want?' : 'Who goes?'}
            actions={
                step === 1 ? (
                    <>
                        <Button variant="tertiary" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={!add} onClick={() => setStep(2)}>
                            Next
                        </Button>
                    </>
                ) : (
                    <>
                        <Button variant="tertiary" onClick={() => setStep(1)}>
                            Back
                        </Button>
                        <Button disabled={busy || (drop === null && !canSkip)} onClick={submit}>
                            {busy ? 'Filing' : 'File claim'}
                        </Button>
                    </>
                )
            }
        >
            <div className="tr-steps" aria-hidden="true">
                <span className={step === 1 ? 'on' : 'done'}>1 Add</span>
                <span className={step === 2 ? 'on' : ''}>2 Drop</span>
            </div>
            {step === 1 ? (
                <FreeAgentPicker rostered={rostered} selected={new Set(add ? [add.id] : [])} onToggle={(g) => setAdd((cur) => (cur?.id === g.id ? null : g))} />
            ) : (
                <>
                    <div className="tr-swap">
                        <div className="tr-swap__side tr-swap__side--add">
                            <span className="tr-kicker">Add</span>
                            {add && <GymnastLine g={add} />}
                        </div>
                        <span className="tr-swap__arrow" aria-hidden="true">
                            ⇄
                        </span>
                        <div className="tr-swap__side tr-swap__side--drop">
                            <span className="tr-kicker">Drop</span>
                            {dropG ? <GymnastLine g={dropG} /> : <span className="tr-muted">{canSkip ? 'Open spot' : 'Pick someone below'}</span>}
                        </div>
                    </div>
                    <DropList roster={myRoster} canSkip={canSkip} value={drop} onChange={setDrop} />
                    <p className="tr-fine">
                        This becomes choice #{nextRank}. Your roster only changes if the claim wins. Gymnasts who've scored the fewest points for your team are listed first. Points shown are only scores that counted toward your team total, so a gymnast with a good average can still show 0 if she sat out of your lineup or her score was dropped.
                    </p>
                    {error && <p className="tr-error">{error}</p>}
                </>
            )}
        </Dialog>
    );
}

// ---------------------------------------------------------------------------

const KIND_LABEL: Record<TxKind, string> = {
    add: 'Add',
    drop: 'Drop',
    waiver: 'Waiver',
    trade: 'Trade',
    commissioner: 'League host',
    autodraft: 'Autodraft'
};

type HistoryFilter = 'all' | 'waiver' | 'trade' | 'moves';

function HistoryPanel({ history, teamById, myMemberId }: { history: Transaction[]; teamById: Map<number, LeagueTeam>; myMemberId: number }) {
    const [filter, setFilter] = useState<HistoryFilter>('all');
    const [mine, setMine] = useState(false);
    const shown = history.filter((t) => {
        if (filter === 'waiver' && t.kind !== 'waiver') return false;
        if (filter === 'trade' && t.kind !== 'trade' && t.kind !== 'commissioner') return false;
        if (filter === 'moves' && t.kind !== 'add' && t.kind !== 'drop') return false;
        if (mine && !t.items.some((i) => i.memberId === myMemberId)) return false;
        return true;
    });

    return (
        <section className="tr-history">
            <div className="tr-history__filters">
                <SegmentedToggle
                    size="sm"
                    value={filter}
                    onChange={setFilter}
                    options={[
                        { value: 'all' as HistoryFilter, label: 'All' },
                        { value: 'waiver' as HistoryFilter, label: 'Waivers' },
                        { value: 'trade' as HistoryFilter, label: 'Trades' },
                        { value: 'moves' as HistoryFilter, label: 'Adds & drops' }
                    ]}
                />
                <label className="tr-toggle">
                    <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only my team
                </label>
            </div>
            {shown.length === 0 ? (
                <p className="tr-card tr-muted">Nothing here yet. Roster moves after Week 1 locks, waiver results and league host moves all show up here.</p>
            ) : (
                <ol className="tr-timeline">
                    {shown.map((t) => {
                        const byTeam = new Map<string, typeof t.items>();
                        for (const i of t.items) {
                            const k = `${i.memberId ?? 'x'}|${i.teamName}`;
                            byTeam.set(k, [...(byTeam.get(k) ?? []), i]);
                        }
                        return (
                            <li key={t.id} className={`tr-tx tr-tx--${t.kind}`}>
                                <div className="tr-tx__head">
                                    <span className={`tr-chip tr-chip--${t.kind}`}>{KIND_LABEL[t.kind]}</span>
                                    <time className="tr-muted">{formatWhen(t.createdAt)}</time>
                                    <span className="tr-week">Counts from Week {effectiveWeek(t.createdAt)}</span>
                                </div>
                                <div className="tr-tx__teams">
                                    {Array.from(byTeam.entries()).map(([k, items]) => {
                                        const team = items[0].memberId ? teamById.get(items[0].memberId) : undefined;
                                        return (
                                            <div key={k} className="tr-tx__team">
                                                <span className="tr-tx__teamname">
                                                    <TeamBadge color1={team?.color1 ?? null} color2={team?.color2 ?? null} size="sm" />
                                                    {items[0].teamName}
                                                    {items[0].memberId === myMemberId && <span className="tr-you">You</span>}
                                                </span>
                                                <ul>
                                                    {items
                                                        .sort((a, b) => (a.action === b.action ? 0 : a.action === 'add' ? -1 : 1))
                                                        .map((i) => (
                                                            <li key={i.gymnast.id + i.action} className={`tr-tx__item tr-tx__item--${i.action}`}>
                                                                <span className={`tr-sign tr-sign--${i.action}`}>{i.action === 'add' ? '+' : '−'}</span>
                                                                {i.gymnast.name}
                                                                <span className="tr-muted"> · {i.gymnast.school}</span>
                                                            </li>
                                                        ))}
                                                </ul>
                                            </div>
                                        );
                                    })}
                                </div>
                                {t.note && <p className="tr-tx__note">“{t.note}”</p>}
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------

function CommishPanel({
    membership,
    teams,
    rostered,
    onChanged,
    children
}: {
    membership: LeagueMembership;
    teams: LeagueTeam[];
    rostered: Map<number, number>;
    onChanged: () => void;
    children?: ReactNode;
}) {
    const toast = useToast();
    const league = membership.league;
    const [counts, setCounts] = useState<Record<number, number>>({});
    const [last, setLast] = useState<LastRun | null>(null);
    const [confirm, setConfirm] = useState(false);
    const [running, setRunning] = useState(false);
    const [moveOpen, setMoveOpen] = useState(false);
    // One id per confirmation dialog: a double tap or retry reuses it, so the database runs it once.
    const requestId = useRef<string>('');

    const load = useCallback(() => {
        if (league.tradeMode !== 'waiver') return;
        pendingCounts(league.id).then(setCounts).catch(() => {});
        lastWaiverRun(league.id).then(setLast).catch(() => {});
    }, [league.id, league.tradeMode]);
    useEffect(load, [load]);

    const totalPending = Object.values(counts).reduce((a, b) => a + b, 0);

    async function runNow() {
        setRunning(true);
        try {
            const r = await processWaiversNow(league.id, requestId.current);
            toast(
                r.repeat ? 'Already processed.' : r.awarded === 0 ? 'Waivers ran. No claims were awarded.' : `Waivers ran. ${r.awarded} claim${r.awarded === 1 ? '' : 's'} awarded.`,
                'success'
            );
            setConfirm(false);
            load();
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setRunning(false);
        }
    }

    return (
        <div className="tr-grid tr-grid--commish">
            {children}
            <section className="tr-card">
                <div className="tr-card__head">
                    <h2>Roster moves</h2>
                    <Button onClick={() => setMoveOpen(true)}>Make a move</Button>
                </div>
                <p className="tr-muted">
                    Swap a team's gymnast for someone from the draft pool, fill an open spot, or release someone. Each move needs a short note and shows up
                    in History for the whole league.
                </p>
            </section>

            {league.tradeMode === 'waiver' && (
                <section className="tr-card">
                    <div className="tr-card__head">
                        <h2>Waivers</h2>
                        <Button
                            variant="secondary"
                            onClick={() => {
                                requestId.current = crypto.randomUUID();
                                setConfirm(true);
                            }}
                        >
                            Process waivers now
                        </Button>
                    </div>
                    <p className="tr-muted">
                        {totalPending} pending claim{totalPending === 1 ? '' : 's'}.{' '}
                        {last?.finishedAt
                            ? `Last run ${formatWhen(last.finishedAt)} (${last.manual ? 'manual' : 'scheduled'}), ${last.awarded} awarded.`
                            : 'Waivers have not run yet.'}
                    </p>
                    <ul className="tr-counts">
                        {teams.map((t) => (
                            <li key={t.memberId}>
                                <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                <span className="tr-ellipsis">{t.teamName}</span>
                                <span className="tr-counts__n">{counts[t.memberId] ?? 0}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="tr-fine">You see how many claims each team has, never which gymnasts.</p>
                </section>
            )}

            <Dialog
                open={confirm}
                onClose={() => !running && setConfirm(false)}
                title="Process waivers now?"
                actions={
                    <>
                        <Button variant="tertiary" disabled={running} onClick={() => setConfirm(false)}>
                            Not now
                        </Button>
                        <Button disabled={running} onClick={runNow}>
                            {running ? 'Processing' : 'Process now'}
                        </Button>
                    </>
                }
            >
                <p>
                    This runs all {totalPending} pending claim{totalPending === 1 ? '' : 's'} right away, in waiver order, the same way the scheduled
                    run would. Rosters change immediately and it can't be undone.
                </p>
            </Dialog>

            {moveOpen && (
                <MoveDialog
                    leagueId={league.id}
                    leagueName={league.name}
                    rosterSize={league.rosterSize}
                    teams={teams}
                    rostered={rostered}
                    onClose={() => setMoveOpen(false)}
                    onDone={() => {
                        setMoveOpen(false);
                        toast('Move made and posted to History', 'success');
                        onChanged();
                    }}
                />
            )}
        </div>
    );
}

const FREE = -1;

function MoveDialog({
    leagueId,
    leagueName,
    rosterSize,
    teams,
    rostered,
    onClose,
    onDone
}: {
    leagueId: number;
    leagueName: string;
    rosterSize: number;
    teams: LeagueTeam[];
    rostered: Map<number, number>;
    onClose: () => void;
    onDone: () => void;
}) {
    const [a, setA] = useState<number>(teams[0]?.memberId ?? 0);
    // Moves are always between one team and the draft pool: no team-to-team swaps.
    const b = FREE;
    const [rosters, setRosters] = useState<Record<number, Gymnast[]>>({});
    const [fromA, setFromA] = useState<Set<number>>(new Set());
    const [fromB, setFromB] = useState<Map<number, Gymnast>>(new Map());
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        for (const id of [a, b]) {
            if (id !== FREE && !rosters[id]) {
                api.rosterForMember(id).then((r) => setRosters((cur) => ({ ...cur, [id]: r.map((x) => x.gymnast) })));
            }
        }
    }, [a, b, rosters]);

    useEffect(() => {
        setFromA(new Set());
    }, [a]);

    const teamOpts = teams.map((t) => ({ value: String(t.memberId), label: t.teamName }));
    const aName = teams.find((t) => t.memberId === a)?.teamName ?? '';
    const bName = b === FREE ? 'Draft pool' : teams.find((t) => t.memberId === b)?.teamName ?? '';
    const rosterA = rosters[a] ?? [];
    const rosterB = b === FREE ? [] : rosters[b] ?? [];
    const sizeA = rosterA.length - fromA.size + fromB.size;
    const sizeB = rosterB.length - fromB.size + fromA.size;
    const over = sizeA > rosterSize ? aName : b !== FREE && sizeB > rosterSize ? bName : null;
    const empty = fromA.size === 0 && fromB.size === 0;

    function toggleA(id: number) {
        setFromA((cur) => {
            const n = new Set(cur);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
        });
    }
    function toggleB(g: Gymnast) {
        setFromB((cur) => {
            const n = new Map(cur);
            if (n.has(g.id)) n.delete(g.id);
            else n.set(g.id, g);
            return n;
        });
    }

    async function submit() {
        const moves: RosterMove[] = [
            ...Array.from(fromA).map((id) => ({ gymnastId: id, fromMemberId: a, toMemberId: b === FREE ? null : b })),
            ...Array.from(fromB.keys()).map((id) => ({ gymnastId: id, fromMemberId: b === FREE ? null : b, toMemberId: a }))
        ];
        setBusy(true);
        setError(null);
        try {
            await commissionerMove(leagueId, moves, note);
            onDone();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    const nameOf = (id: number) => {
        const g = rosterA.find((x) => x.id === id);
        return g ? `${g.firstName} ${g.lastName}` : '';
    };

    return (
        <Dialog
            open
            size="lg"
            onClose={onClose}
            title={`Roster move · ${leagueName}`}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={busy || empty || !!over || note.trim().length < 3} onClick={submit}>
                        {busy ? 'Saving' : 'Make move'}
                    </Button>
                </>
            }
        >
            <p className="tr-fine tr-move__intro">
                As league host you can change any team's roster here: swap one of their gymnasts for someone from the draft pool, fill an open spot, or
                release someone. The whole league sees the move and your note in History.
            </p>
            <div className="tr-move">
                <div className="tr-move__side">
                    <p className="tr-kicker">Team in {leagueName}</p>
                    <Dropdown options={teamOpts} value={String(a)} onChange={(v) => setA(Number(v))} />
                    <p className="tr-fine">Pick who leaves {aName}.</p>
                    <ul className="tr-pick-list tr-pick-list--short">
                        {rosterA.map((g) => (
                            <li key={g.id}>
                                <button type="button" className={`tr-pick${fromA.has(g.id) ? ' tr-pick--on' : ''}`} aria-pressed={fromA.has(g.id)} onClick={() => toggleA(g.id)}>
                                    <span className="tr-pick__mark tr-pick__mark--box" aria-hidden="true" />
                                    <GymnastLine g={g} />
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="tr-move__side">
                    <p className="tr-kicker">Draft pool</p>
                    <p className="tr-fine">{b === FREE ? `Pick gymnasts from the draft pool who join ${aName}.` : `Pick who leaves ${bName}.`}</p>
                    {b === FREE ? (
                        <FreeAgentPicker rostered={rostered} selected={new Set(fromB.keys())} onToggle={toggleB} multi />
                    ) : (
                        <ul className="tr-pick-list tr-pick-list--short">
                            {rosterB.map((g) => (
                                <li key={g.id}>
                                    <button type="button" className={`tr-pick${fromB.has(g.id) ? ' tr-pick--on' : ''}`} aria-pressed={fromB.has(g.id)} onClick={() => toggleB(g)}>
                                        <span className="tr-pick__mark tr-pick__mark--box" aria-hidden="true" />
                                        <GymnastLine g={g} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>

            <div className="tr-move__summary" aria-live="polite">
                {empty ? (
                    <span className="tr-muted">Nothing selected yet.</span>
                ) : (
                    <>
                        <div>
                            <strong>{aName}</strong> gets{' '}
                            {fromB.size ? Array.from(fromB.values()).map((g) => `${g.firstName} ${g.lastName}`).join(', ') : 'nobody'}
                            <span className="tr-muted">
                                {' '}
                                · {sizeA}/{rosterSize}
                            </span>
                        </div>
                        <div>
                            <strong>{bName}</strong> gets{' '}
                            {fromA.size ? Array.from(fromA).map(nameOf).join(', ') : 'nobody'}
                            {b !== FREE && (
                                <span className="tr-muted">
                                    {' '}
                                    · {sizeB}/{rosterSize}
                                </span>
                            )}
                        </div>
                    </>
                )}
                {over && <p className="tr-error">{over} would have more than {rosterSize} gymnasts.</p>}
            </div>
            <TextField label="Note for the league (required)" value={note} onChange={setNote} multiline rows={2} placeholder="e.g. Injury replacement, approved in Discord" />
            {error && <p className="tr-error">{error}</p>}
        </Dialog>
    );
}
