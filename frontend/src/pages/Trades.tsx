import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, DownloadSimpleIcon, Dropdown, LoadingIndicator, InjuryIcon, SearchBar, SegmentedToggle, TextField } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { api, AVERAGES_SEASON, Gymnast, LeagueMembership, User } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useRefresh } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { effectiveWeek, firstWaiverRun, formatCountdown, formatLock, formatWhen, lockAt, now as clockNow } from '../lib/season';
import { EVENT_SHORT, EVENTS, Event, fmtScore, isTopScore, ordinal } from '../lib/lineups';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import {
    noTradesLocked,
    cancelClaim,
    changeSummary,
    hostAtEach,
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
    updateClaim,
    waiverBaseOrder,
    WaiverClaim,
    fetchMyRequests,
    fetchPendingRequests,
    TradeRequest,
    tradeRequestsOpen,
    waiversOpenAt,
    fetchContributions,
    sortForDrop
} from '../lib/trades';

/** The league's host, or an admin helping out. An admin with a team here is a player like everyone else, so only the host moves other teams. */
function hostsHere(m: LeagueMembership, user: Pick<User, 'id' | 'role'> | null): boolean {
    if (!user) return false;
    return m.league.commissionerId === user.id || (user.role === 'admin' && !(m.userId === user.id && m.isPlaying));
}

/** Points each of my gymnasts has scored for my team this season (for drop pickers). */
export const ContribContext = createContext<Map<number, number>>(new Map());
import { RequestDialog, RequestsPanel, ReviewQueue } from './TradeRequests';
import { DraftIcon } from '../components/DraftIcons';
import { injuryLabel } from '../lib/injury';
import type { PickHelp } from '../lib/pickHelp';
import { DRAFT_ROOM_FILTER, DRAFT_SORTS, EVENT_SORTS, hiddenByInjury, InjuredButton, InjuredMatches, passesPoolFilter, PoolFilters, type PoolSort } from '../components/PoolFilters';
import { SchoolLogo } from '../components/SchoolLogo';
import { useDialogFeedback } from '../components/DialogFeedback';
import { PreseasonCard } from '../components/PreseasonCard';
import { TeamBadge } from '../components/TeamBadge';
import { Switch } from '../components/Switch';
import { useToast } from '../components/Toast';
import { classLabel, GymnastSheet, SheetPick, useGymnastSheet } from '../components/GymnastSheet';
import '../styles/trades.css';
import { PartnerPanel } from './PartnerSwaps';
import { fetchPartnerSwap, PARTNER_SWAP, partnerOf, PartnerSwap, partnerSwapsOn } from '../lib/partnerSwaps';
import { InactiveTeam, restoreTeam, useInactiveTeams } from '../lib/inactiveTeams';
import { syncDiscord } from '../lib/discord';
import { withHostOverride } from '../lib/hostOverride';
import { poolFor, usePoolFor } from '../lib/otherTeams';
import { inPool, oneEach, PoolLimit, poolRule, schoolClash, schoolmate } from '../lib/draftPool';
import { GYMCORD_RANKING } from '../lib/gymcordList';
import { isSchoolSearch, rankBySearch, searchGone } from '../lib/search';
import { GYMNAST_HEADINGS, gymnastCells, saveSpreadsheet } from '../lib/spreadsheet';
import { HARD_MODE_NOTE, useStatsHidden } from '../lib/hardMode';
import { bestCount, bestOf, compareStats, isBestSort, needsSeasonStats, RowStats, rowStats, STAT_WORDS, useSeasonStats, type BestCount } from '../lib/poolStats';
import { ClubHighs, clubHighLabel, compareClubHighs, useClubHighs } from '../lib/clubHighs';

type Tab = 'waivers' | 'requests' | 'partner' | 'history' | 'commish';
type EventPick = 'all' | Event;

const PRIORITY_NOTE: Record<string, string> = {
    reverse_snake: 'The order flips every round.',
    reverse_rotating: 'After each round, whoever went first moves to the back.',
    reverse_fixed: 'The order stays the same every round.'
};

function gymnastAvg(g: Gymnast, event: EventPick): number | null {
    if (event === 'all') return g.seasonAverage ?? null;
    return g.eventAverages[event] ?? null;
}

/** Freshmen, and anyone else without an average on any event last season. */
export const hasScores = (g: Gymnast) => EVENTS.some((e) => g.events[e] || g.eventAverages[e] != null);

/** Every event average added up. Anyone with all four comes out ahead of anyone with three, and so on. */
const eventTotal = (g: Gymnast) => EVENTS.reduce((sum, e) => sum + (g.eventAverages[e] ?? 0), 0);

/** "39.58 AVG" for all-arounders (their four event averages added up), "9.90 AVG" for everyone else. */
/** "9.950 NQS". Where a menu already names the score, the page can hide the unit. */
const withUnit = (score: string, unit: string) => (
    <>
        {score}
        <span className="tr-g__unit"> {unit}</span>
    </>
);

function averageLabel(g: Gymnast, event: EventPick): ReactNode {
    const four = EVENTS.map((e) => g.eventAverages[e]);
    const allAround = event === 'all' && four.every((v) => v != null);
    const avg = allAround ? four.reduce<number>((sum, v) => sum + v!, 0) : gymnastAvg(g, event);
    // The nudge keeps 9.895 from showing as 9.89.
    return avg == null ? null : withUnit((Math.round(avg * 100 + 1e-6) / 100).toFixed(2), 'AVG');
}

export function GymnastLine({ g, event = 'all', onOpen, showPts, oneScore, club, tag, aaTotal, injuryIcon, listed, year, logoOnly, stats, help, green, best }: { /** Her best three, two or one events in place of her all-around. */ best?: BestCount | null; g: Gymnast; event?: EventPick; onOpen?: (g: Gymnast) => void; showPts?: boolean; /** One score, instead of every event's: the average, club high or "No scores". */ oneScore?: boolean; /** Shown in place of "No scores". */ club?: ClubHighs; /** Sits left of the scores, so they stay lined up. */ tag?: ReactNode; /** Show the all-around total beside "AA". */ aaTotal?: boolean; /** Mark injured with an icon instead of the word. */ injuryIcon?: boolean; /** Mark gymnasts on your draft list. */ listed?: boolean; /** Show her class year. */ year?: boolean; /** Leave the school's name out: the logo says it. */ logoOnly?: boolean; /** Shown in place of her averages. */ stats?: RowStats; /** Shown under her name instead of her school and all-around. */ help?: PickHelp; /** The best scores get a hint of green, as on Gymnast stats. */ green?: boolean; }) {
    const contrib = useContext(ContribContext);
    const statsHidden = useStatsHidden();
    const pts = showPts ? contrib.get(g.id) ?? 0 : null;
    const scores = stats?.events ?? g.eventAverages;
    const statScore = stats && event !== 'all' ? scores[event] : null;
    const avg = !stats ? averageLabel(g, event) : statScore != null && !stats.single ? withUnit(fmtScore(statScore), stats.unit) : null;
    const clubHigh = stats ? stats.single?.score : oneScore && avg == null && club ? clubHighLabel(club, event) : null;
    const top = event === 'all' && best ? bestOf(g, best) : null;
    const events = EVENTS.filter((e) => g.events[e]).map((e) => EVENT_SHORT[e]);
    const about = [!logoOnly && g.team.shortName, year && g.classYear].filter(Boolean);
    const injured = Boolean(g.injuryStatus && g.injuryStatus !== 'healthy');
    const total = !aaTotal || stats?.single ? null : stats ? stats.aa : EVENTS.every((e) => g.eventAverages[e] != null) ? eventTotal(g) : null;
    // All-arounders (and multi-event gymnasts) show each event's average, not one blended number.
    const evScores = (stats ? EVENTS.filter((e) => scores[e] != null || (g.events[e] && stats.unit)) : g.events.allAround || total != null ? EVENTS : EVENTS.filter((e) => g.events[e])).map((e) => [e, scores[e]] as const);
    const columns = event === 'all' && evScores.length > 0 && (stats ? !stats.single : !oneScore);
    // By the number on screen, so two 9.900s never look different. Level 10 highs (no unit) are scored differently, so they stay gray.
    const isTop = (v: number | null, digits = 3) => Boolean(green) && v != null && stats?.unit !== '' && (stats?.top ? stats.top(v) : isTopScore(Number(fmtScore(v, digits)), stats?.unit === STAT_WORDS.high.unit));
    /** The one score shown while an event is picked. Averages have two decimals there. */
    const topAvg = event !== 'all' && (stats ? isTop(statScore) : isTop(gymnastAvg(g, event), 2));
    // The icons follow the last word, also when a long name takes two lines.
    const name = (
        <>
            <span className="tr-g__who">
                {g.firstName} {g.lastName}
            </span>
            {((injuryIcon && injured) || listed) && (
                <span className="tr-g__marks" aria-hidden="true">
                    {injuryIcon && injured && (
                        <span className="tr-g__mark tr-g__mark--injured" title={injuryLabel(g.injuryStatus, g.injuryNote)}>
                            <InjuryIcon size={15} />
                        </span>
                    )}
                    {listed && (
                        <span className="tr-g__mark tr-g__mark--listed" title="On your draft list">
                            <DraftIcon name="bookmark" size={14} />
                        </span>
                    )}
                </span>
            )}
        </>
    );
    return (
        <span className="tr-g">
            <SchoolLogo team={g.team} size={26} />
            <span className="tr-g__text">
                <span className="tr-g__line">
                    {onOpen ? (
                        <button type="button" className="tr-g__name tr-linkish" onClick={() => onOpen(g)}>
                            {name}
                        </button>
                    ) : (
                        <span className="tr-g__name">{name}</span>
                    )}
                    {injuryIcon && injured && <span className="sr-only">Injured</span>}
                    {listed && <span className="sr-only">On your draft list</span>}
                </span>
                {help ? (
                    <span className="tr-g__sub ld-adds">
                        {help.adds != null && <span className="ld-adds__n">+{help.adds.toFixed(2)}</span>}
                        <span className="ld-adds__why">{help.note}</span>
                    </span>
                ) : statsHidden ? (
                    <span className="tr-g__sub tr-g__sub--who">
                        {!logoOnly && <span className="tr-g__hidden-school">{g.team.shortName}{classLabel(g) && ' · '}</span>}
                        {classLabel(g)}
                        {injured && !injuryIcon && <span className="tr-inj"> · injured</span>}
                    </span>
                ) : (
                <span className="tr-g__sub">
                    {about.length > 0 && <span className="tr-g__school">{about.join(' · ')}</span>}
                    {event !== 'all' && events.length > 0 && `${about.length > 0 ? ' · ' : ''}${events.length === 4 ? 'AA' : events.join(' ')}`}
                    {logoOnly && about.length === 0 && event === 'all' && !stats && !columns && avg == null && `No ${AVERAGES_SEASON} scores`}
                    {top && (
                        <span className="tr-g__aa tr-g__aa--best">
                            {about.length > 0 && <span className="tr-g__dot"> · </span>}
                            {best === 1 ? `${EVENT_SHORT[top.event]} ${fmtScore(top.total)}` : <><span className="tr-g__aaword">Best {best} </span>{top.total.toFixed(2)}</>}
                        </span>
                    )}
                    {event === 'all' && !best && (total != null || (g.events.allAround && !stats)) && (
                        <span className="tr-g__aa">
                            {about.length > 0 && <span className="tr-g__dot"> · </span>}AA{total != null && ` ${(Math.round(total * 100 + 1e-6) / 100).toFixed(2)}`}
                        </span>
                    )}
                    {injured && !injuryIcon && <span className="tr-inj"> · injured</span>}
                </span>
                )}
                {pts != null && <span className="tr-g__sub tr-pts">{pts > 0 ? `${fmtScore(pts)} points for your team` : 'No points for your team yet'}</span>}
            </span>
            {tag}
            {statsHidden || help ? null : columns ? (
                <span className="tr-g__evs" aria-label={stats ? (stats.unit ? `Event scores: ${stats.unit}` : 'Level 10 highs') : 'Event averages'}>
                    {evScores.map(([e, v]) => (
                        <span key={e} className={`tr-g__ev tr-g__ev--${e}`}>
                            <span className="tr-g__evk">{EVENT_SHORT[e]}</span>
                            <span className={`tr-g__evv${isTop(v) ? ' tr-g__evv--top' : ''}`}>{v == null ? '–' : (stats?.fmt ?? fmtScore)(v)}</span>
                        </span>
                    ))}
                </span>
            ) : (
                avg != null ? (
                    <span className={`tr-g__avg${topAvg ? ' tr-g__avg--top' : ''}`}>{avg}</span>
                ) : clubHigh ? (
                    <span className="tr-g__club">
                        <span className="tr-g__avg">{clubHigh}</span>
                        <span>{stats?.single?.label ?? `Level ${club!.level} high`}</span>
                    </span>
                ) : (
                    (oneScore || stats) && <span className="tr-g__none">{stats?.none ?? `No ${AVERAGES_SEASON} scores`}</span>
                )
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
    const [params] = useSearchParams();
    const [claimOpen, setClaimOpen] = useState(false);
    const [requests, setRequests] = useState<TradeRequest[]>([]);
    const [queue, setQueue] = useState<TradeRequest[]>([]);
    const [requestOpen, setRequestOpen] = useState(false);
    const [swap, setSwap] = useState<PartnerSwap | null>(null);
    const [savingPool, setSavingPool] = useState(false);
    const [contrib, setContrib] = useState<Map<number, number>>(new Map());
    const seasonYear = season.season;
    const [sheet, setSheet] = useState<Gymnast | null>(null);

    const inactive = useInactiveTeams(membership);
    const isCommish = withHostOverride(membership?.id, Boolean(membership && hostsHere(membership, user)));
    const rostersLocked = season.phase !== 'preseason';
    const seasonOver = season.phase === 'postseason';

    // The team this page is for now, so data that arrives after switching leagues isn't shown.
    const shownId = useRef(0);
    shownId.current = Number(membershipId);

    const reload = useCallback(async (m: LeagueMembership, commish: boolean, wanted: () => boolean = () => true) => {
        const reqOpen = tradeRequestsOpen(m.league);
        const [t, roster, leagueRoster, c, o, nr, h, mine, q, contrib, sw] = await Promise.all([
            fetchLeagueTeams(m.leagueId),
            api.rosterForMember(m.id),
            api.rosterForLeague(m.leagueId),
            m.league.tradeMode === 'waiver' ? fetchMyClaims(m.id) : Promise.resolve({ pending: [], recent: [] }),
            m.league.tradeMode === 'waiver' ? waiverBaseOrder(m.leagueId) : Promise.resolve([] as number[]),
            m.league.tradeMode === 'waiver' ? nextWaiverRun(m.leagueId) : Promise.resolve(null),
            fetchHistory(m.leagueId),
            reqOpen ? fetchMyRequests(m.id) : Promise.resolve([] as TradeRequest[]),
            reqOpen && commish ? fetchPendingRequests(m.leagueId) : Promise.resolve([] as TradeRequest[]),
            fetchContributions(m.id, seasonYear).catch(() => new Map<number, number>()),
            m.isPlaying && partnerSwapsOn(m.league) ? fetchPartnerSwap(m.id, seasonYear, effectiveWeek(clockNow())) : Promise.resolve(null)
        ]);
        if (!wanted()) return;
        setSwap(sw);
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
            if (params.get('tab') === 'history') setTab('history');
            else if (!m.isPlaying || (params.get('tab') === 'host' && m.league.commissionerId === m.userId)) setTab('commish');
            try {
                await reload(m, withHostOverride(m.id, hostsHere(m, user)));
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

    useRefresh(async () => {
        if (!membership || loading) return;
        const m = await api.getMembershipById(membership.id);
        if (!m || shownId.current !== m.id) return;
        setMembership(m);
        await reload(m, withHostOverride(m.id, hostsHere(m, user)), () => shownId.current === m.id);
    });

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const league = membership.league;
    const myRemoval = inactive.of(membership.id)?.removed;
    const myTeamRemoved = Boolean(myRemoval);
    const teamById = new Map(teams.map((t) => [t.memberId, t]));

    /** Everyone nobody has, checked when tapped so it's never out of date. Best all-around first, like the pickers. */
    async function downloadPool() {
        setSavingPool(true);
        try {
            const [{ gymnasts }, taken, myPool] = await Promise.all([api.gymnasts({}), api.rosterForLeague(league.id), poolFor(league.poolLimit, league.id, membership!.userId)]);
            const gone = new Set(taken.map((r) => r.gymnastId));
            const free = gymnasts.filter((g) => !gone.has(g.id) && inPool(g, myPool)).sort((a, b) => eventTotal(b) - eventTotal(a) || gymcordRank(a) - gymcordRank(b));
            const saved = await saveSpreadsheet([league.name, 'draft pool'], [[...GYMNAST_HEADINGS, ...EVENTS.map((e) => `${EVENT_SHORT[e]} Avg`)], ...free.map((g) => [...gymnastCells(g), ...EVENTS.map((e) => g.eventAverages[e])])]);
            if (saved) toast(saved, 'success');
        } catch {
            toast("The draft pool didn't download. Check your connection and try again.", 'warning');
        } finally {
            setSavingPool(false);
        }
    }
    const refresh = () => Promise.all([reload(membership, isCommish), inactive.reload()]).catch((e) => toast(tradeErrorMessage(e), 'warning'));
    const reqOpen = tradeRequestsOpen(league);
    const isWaiver = league.tradeMode === 'waiver';

    // A host who isn't playing has no team, and a removed team can't make moves, so only History and the League host tab apply.
    const playing = membership.isPlaying && !myTeamRemoved;
    const shown = !playing && tab !== 'commish' ? 'history' : tab;
    const partner = partnerSwapsOn(league) ? partnerOf(membership.id, teams) : undefined;
    const askedOfMe = swap?.status === 'pending' && !swap.mine;
    const tabs = [
        ...(playing && (isWaiver || !reqOpen) ? [{ value: 'waivers' as Tab, label: isWaiver ? 'Waivers' : 'Trades' }] : []),
        ...(playing && reqOpen ? [{ value: 'requests' as Tab, label: isWaiver && !league.anyReasonSwaps ? 'Injury trades' : 'Requests' }] : []),
        ...(playing && partner ? [{ value: 'partner' as Tab, label: askedOfMe ? 'Partner (1)' : 'Partner' }] : []),
        { value: 'history' as Tab, label: 'History' },
        ...(isCommish ? [{ value: 'commish' as Tab, label: queue.length ? `Host (${queue.length})` : 'Host' }] : [])
    ];

    const claimsOpenAt = waiversOpenAt(league, season.season);
    const waiversOpen = season.now.getTime() >= claimsOpenAt.getTime();
    const requestsOpenAt = lockAt(season.season, 1);
    const seasonOverCard = (
        <section className="tr-card tr-empty">
            <h2>The season is over</h2>
            <p>Rosters are final. You can still see every move from this season in History.</p>
        </section>
    );
    // Teams that add their own gymnasts can still change them until Week 1 locks.
    const untilThen =
        league.draftStyle !== 'previously_drafted' ? '' : league.placeholders ? ' Rosters are locked until then.' : ' Until Week 1 locks, add and drop gymnasts on the Draft tab.';
    const waiversCard = (
        <PreseasonCard membership={membership} title={`Waivers open after Week ${league.waiverStartWeek - 1} locks`} at={claimsOpenAt}>
            The first waivers run <span className="pre-nowrap">{formatLock(firstWaiverRun(league.waiverProcessDay, league.waiverStartWeek, season.season))}.</span>{untilThen}
        </PreseasonCard>
    );
    const injuryOnly = isWaiver && !league.anyReasonSwaps;
    const requestsCard = (
        <PreseasonCard membership={membership} title={`${injuryOnly ? 'Injury trades' : 'Trade requests'} open after Week 1 locks`} at={requestsOpenAt}>
            {isCommish ? 'Then teams can ask you' : 'Then you can ask your league host'} to replace a gymnast{injuryOnly && " who's hurt or has left her school's roster"} with someone from the draft pool.{untilThen}
        </PreseasonCard>
    );

    return (
        <ContribContext.Provider value={contrib}>
        <main className="page page--wide tr">
            <header className="tr-head">
                <h1 className="sr-only">Trades</h1>
                <div className="tr-links">
                    <Link to={`/leagues/${membership.id}/info`} className="dl-link">Trade rules</Link>
                    <button type="button" className="dl-link tr-download" disabled={savingPool} onClick={downloadPool}>
                        <DownloadSimpleIcon size={18} /> Download the draft pool
                    </button>
                </div>
                <div className="tr-tabs">
                    <SegmentedToggle size="sm" value={shown} onChange={setTab} options={tabs} />
                </div>
            </header>

            {myTeamRemoved && (
                <p className="tr-preseason-note" role="status">
                    {myRemoval?.byHost ? 'The league host removed your team' : 'Your team was removed after 3 weeks in a row with no lineup'}, so it can't make trades.{!isCommish && ' Ask your league host to bring it back.'}
                </p>
            )}

            {league.otherTradeRules && !seasonOver && <p className="tr-rules-line">House rules: {league.otherTradeRules}</p>}

            {shown === 'waivers' &&
                (league.tradeMode !== 'waiver' ? (
                    <section className="tr-card tr-empty">
                        <h2>This league has no trades</h2>
                        <p>
                            {noTradesLocked(league, rostersLocked)
                                ? 'Rosters are locked for the season.'
                                : league.draftStyle === 'previously_drafted'
                                  ? `Rosters lock when Week 1 locks, ${formatLock(lockAt(season.season, 1))}.`
                                  : 'Rosters lock after the draft.'}{' '}
                            {isCommish ? 'To fix a mistake, move a gymnast from the Host tab.' : 'If something needs fixing, ask your league host.'} Every
                            move shows up in History.
                        </p>
                        {!rostersLocked && league.draftStyle === 'previously_drafted' && (
                            <Link to={`/leagues/${membership.id}`} className="tr-cta">
                                Go to my roster
                            </Link>
                        )}
                    </section>
                ) : !rostersLocked ? (
                    waiversCard
                ) : seasonOver ? (
                    seasonOverCard
                ) : !waiversOpen ? (
                    <section className="tr-card tr-empty">
                        <h2>Waivers start in Week {league.waiverStartWeek}</h2>
                        <p>
                            You can put in claims once Week {league.waiverStartWeek - 1} locks, {formatLock(claimsOpenAt)}.
                            {nextRun && ` The first waivers run ${formatLock(nextRun)}.`}
                        </p>
                    </section>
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

            {shown === 'requests' && reqOpen && !rostersLocked && requestsCard}
            {shown === 'requests' && reqOpen && seasonOver && seasonOverCard}
            {shown === 'requests' && reqOpen && rostersLocked && !seasonOver && (
                <RequestsPanel
                    membership={membership}
                    requests={requests}
                    isCommish={isCommish}
                    onNew={() => setRequestOpen(true)}
                    onChanged={refresh}
                    onOpen={setSheet}
                />
            )}

            {shown === 'partner' && partner && !rostersLocked && (
                <PreseasonCard membership={membership} title="Partner swaps open after Week 1 locks" at={requestsOpenAt}>
                    Then you and {partner.ownerName} can swap one gymnast for another, once a week. You both have to say yes.
                </PreseasonCard>
            )}
            {shown === 'partner' && partner && seasonOver && seasonOverCard}
            {shown === 'partner' && partner && rostersLocked && !seasonOver && (
                <PartnerPanel membership={membership} partner={partner} myRoster={myRoster} swap={swap} onChanged={refresh} onOpen={setSheet} />
            )}

            {shown === 'history' && <HistoryPanel history={history} teamById={teamById} myMemberId={membership.id} hostId={membership.league.commissionerId} />}

            {shown === 'commish' && isCommish && (
                <CommishPanel membership={membership} teams={teams} rostered={rostered} onChanged={refresh}>
                    {inactive.teams.length > 0 && <InactiveTeams leagueId={league.id} teams={inactive.teams} week={season.week} onChanged={refresh} />}
                    {reqOpen && <ReviewQueue opensAt={rostersLocked ? null : requestsOpenAt} beatsWaivers={isWaiver} requests={queue} teamById={teamById} onChanged={refresh} />}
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
                        toast('Claim saved', 'success');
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
    const { lastWeek } = useSeason();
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
            toast('Claim canceled');
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusy(null);
        }
    }

    return (
        <div className="tr-grid tr-grid--commish">
            <details className="tr-card tr-clock">
                <summary>
                    <span className="tr-clock__label">Next waivers</span>
                    <span className="tr-clock__when">{nextRun ? formatLock(nextRun) : 'Not scheduled'}</span>
                    <span className="tr-clock__meta">
                        {nextRun && (
                            <span className={`tr-clock__left${nextRun.getTime() - now.getTime() < 86400000 ? ' tr-clock__left--soon' : ''}`}>
                                in {formatCountdown(nextRun.getTime() - now.getTime())}
                            </span>
                        )}
                        {myPos >= 0 && order.length > 1 && <span>You're {ordinal(myPos + 1)} in line</span>}
                    </span>
                </summary>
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
                    If two teams claim the same gymnast, the team higher in line gets her. Each team can win one claim per round, starting
                    with its first choice. {PRIORITY_NOTE[membership.league.waiverPriority ?? 'reverse_fixed']}
                </p>
            </details>

            <section className="tr-card tr-claims">
                <div className="tr-card__head">
                    <div>
                        <h2>Your claims</h2>
                        {nextRun && (
                            <p className="tr-fine tr-eff">
                                {effectiveWeek(nextRun) > lastWeek
                                    ? 'Waivers run after the last lineups lock, so new claims won’t count this season.'
                                    : `Gymnasts you win can go in your Week ${effectiveWeek(nextRun)} lineup.`}
                            </p>
                        )}
                    </div>
                    <Button onClick={onNew}>New claim</Button>
                </div>
                {pending.length === 0 ? (
                    <p className="tr-muted">
                        No claims yet. A claim asks for a gymnast from the draft pool, and who you'd drop for her. Nothing changes until waivers run{order.length > 1 && ', and other teams can\'t see your claims'}.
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
                                        Cancel claim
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
                                <span className={`tr-chip tr-chip--${c.status}`}>{c.status === 'won' ? 'Won' : c.status === 'lost' ? 'Lost' : 'Not possible'}</span>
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
                    title={`Who would you drop for ${editing.add.firstName} ${editing.add.lastName}?`}
                    roster={myRoster}
                    mate={schoolmate(membership.league.poolLimit, editing.add, myRoster)}
                    rosterSize={membership.league.rosterSize}
                    placeholders={membership.league.placeholders}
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

function useFreeAgents(rostered: Map<number, number>, poolLimit: PoolLimit, pool?: Gymnast[]) {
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
    return useMemo(() => (all ? all.filter((g) => !rostered.has(g.id) && inPool(g, poolLimit)) : null), [all, rostered, poolLimit]);
}

const GYMCORD_RANKS = new Map(GYMCORD_RANKING.map((id, i) => [id, i]));
/** Orders gymnasts with the same average, or none, by the Gymcord ranking. */
const gymcordRank = (g: Gymnast) => GYMCORD_RANKS.get(g.id) ?? GYMCORD_RANKING.length;

const byLastName = (a: Gymnast, b: Gymnast) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);

/** VT, UB, BB and FX once above a list, lined up with the scores in it. */
/** VT, UB, BB and FX above a list, unless nobody on it has event scores (freshmen show one club high instead). */
export function EventHeads({ gymnasts, show = gymnasts.some(hasScores) }: { gymnasts: Gymnast[]; show?: boolean }) {
    const statsHidden = useStatsHidden();
    if (statsHidden || !show) return null;
    return (
        <div className="ev-heads" aria-hidden="true">
            {EVENTS.map((e) => (
                <span key={e}>{EVENT_SHORT[e]}</span>
            ))}
        </div>
    );
}

/** A gymnast to choose. Her name opens her stats, and everywhere else on the row chooses her. */
export function PickRow({
    g,
    event,
    on,
    mark,
    verb,
    drop,
    showPts,
    listed,
    club,
    stats,
    green,
    logoOnly,
    best,
    onToggle,
    onOpen
}: {
    g: Gymnast;
    event?: EventPick;
    on: boolean;
    /** What shows whether she's chosen: a circle for one, a box for several, or the word Draft on your turn. */
    mark: 'round' | 'box' | 'draft';
    /** What choosing her does, for screen readers. */
    verb: string;
    /** Choosing her takes her off a team. */
    drop?: boolean;
    showPts?: boolean;
    listed?: boolean;
    /** Her club highs, shown if she has no college scores. Leave out where club scores don't belong. */
    club?: ReadonlyMap<number, ClubHighs>;
    /** Shown in place of her averages. */
    stats?: RowStats;
    /** The best scores get a hint of green. */
    green?: boolean;
    /** Leave the school's name out: the logo says it. */
    logoOnly?: boolean;
    /** Her best events added up, in place of her all-around. */
    best?: BestCount | null;
    onToggle: () => void;
    onOpen: (g: Gymnast, pick?: SheetPick) => void;
}) {
    return (
        <li className={`tr-pick tr-pick--split${on ? ' tr-pick--on' : ''}${on && drop ? ' tr-pick--drop' : ''}`}>
            <button type="button" className="tr-pick__hit" aria-pressed={on} aria-label={`${verb} ${g.firstName} ${g.lastName}`} onClick={onToggle} />
            {mark !== 'draft' && <span className={`tr-pick__mark${mark === 'box' ? ' tr-pick__mark--box' : ''}`} aria-hidden="true" />}
            <GymnastLine g={g} event={event} aaTotal logoOnly={logoOnly} injuryIcon oneScore={club && !hasScores(g)} club={club?.get(g.id)} stats={stats} green={green} best={best} showPts={showPts} listed={listed} onOpen={(x) => onOpen(x, { verb, on, toggle: onToggle })} />
            {mark === 'draft' && (
                <span className="tr-pick__draft" aria-hidden="true">
                    Draft
                </span>
            )}
        </li>
    );
}

/** Enough for a school's whole roster. */
const GONE_SHOWN = 20;

export function FreeAgentPicker({
    rostered,
    poolLimit,
    selected,
    onToggle,
    multi,
    addButtons,
    onOpen,
    listed,
    pool,
    inRoom,
    drafts,
    takenBy,
    full,
    draftList,
    drafting,
    onSave,
    draftedBy,
    myTeam,
    whose
}: {
    rostered: Map<number, number>;
    /** The league's limit on who can be drafted, if it has one. */
    poolLimit: PoolLimit;
    selected: Set<number>;
    onToggle: (g: Gymnast) => void;
    multi?: boolean;
    /** For building a draft list: like the live draft's pool, with Add on each row. Anyone already on the list is left out. */
    addButtons?: boolean;
    /** Tapping a name opens their stats. */
    onOpen: (g: Gymnast, pick?: SheetPick) => void;
    /** What to show when only gymnasts already on the list match the search. Null if none do. */
    listed?: (query: string) => ReactNode;
    /** Every active gymnast, when the page has already loaded them. */
    pool?: Gymnast[];
    /** On the live draft page, where the event letters stick under the tabs by themselves. */
    inRoom?: boolean;
    /** Choosing who to draft, so the list can be sorted by the same scores as on Lineups. */
    drafts?: boolean;
    /** Gymnasts on other teams. They only show in a search, marked Taken. With this, a search also shows who's already added. */
    takenBy?: ReadonlyMap<number, string>;
    /** No room for more, so Add is off. */
    full?: boolean;
    /** Your ranked list, to mark who's on it. */
    draftList?: Set<number>;
    /** Between turns in the live draft: each row has a bookmark that puts her on your draft list or takes her off, and the rest of the row opens her stats. */
    onSave?: (g: Gymnast) => void;
    /** It's your turn: each row says Draft. */
    drafting?: boolean;
    /** Live draft: who has each gymnast that's gone. A search finds them too, and says so. So does picking a school in the filters. */
    draftedBy?: ReadonlyMap<number, string>;
    /** Who's on the team, where nobody leaves to make room. With one gymnast per school, their schools are left out. */
    myTeam?: Gymnast[];
    /** Whose other teams a leftover league leaves out, when it isn't you: "this player's". */
    whose?: string;
}) {
    const everyoneFree = useFreeAgents(rostered, poolLimit, pool);
    const free = useMemo(() => everyoneFree?.filter((g) => !schoolmate(poolLimit, g, myTeam ?? [])) ?? null, [everyoneFree, poolLimit, myTeam]);
    const statsHidden = useStatsHidden();
    const clubHighs = useClubHighs(!statsHidden);
    const [q, setQ] = useState('');
    const [event, setEvent] = useState<EventPick>('all');
    const [limit, setLimit] = useState(60);
    const [more, setMore] = useState(DRAFT_ROOM_FILTER);
    const [pickedSort, setSort] = useState<PoolSort>('scores');
    // Best scores first would give the stats away.
    const sort = statsHidden ? 'name' : pickedSort;
    const toast = useToast();
    const needsSeason = needsSeasonStats(sort);
    const seasonStats = useSeasonStats(needsSeason, () => {
        setSort('scores');
        toast("Those scores didn't load. Check your connection and try again.", 'warning');
    });
    const loadingStats = needsSeason && !seasonStats;
    /** Sorted by something other than averages or name. While scores load, the list stays as it is. */
    /** Adding up events only makes sense while they all show. One event goes by its average. */
    const best = isBestSort(sort) && event === 'all' ? bestCount(sort) : null;
    const stat = sort === 'scores' || sort === 'name' || isBestSort(sort) || loadingStats ? null : sort;
    const statsFor = (g: Gymnast) => (stat ? rowStats(g, stat, event, seasonStats, clubHighs.get(g.id), hasScores(g)) : undefined);
    // Someone just added stays in place, marked Added, so a quick second tap can't add whoever moves up.
    const [justAdded, setJustAdded] = useState<ReadonlySet<number>>(new Set());
    useEffect(() => {
        setLimit(60);
        setJustAdded(new Set());
    }, [q, event, more, sort]);
    const matches = useMemo(() => {
        if (!free) return [];
        const hiddenHere = (g: Gymnast) => (takenBy && q.trim() ? false : Boolean(takenBy?.has(g.id)) || (addButtons && selected.has(g.id) && !justAdded.has(g.id)));
        const rating = (g: Gymnast) => (event === 'all' ? eventTotal(g) : gymnastAvg(g, event) ?? 0);
        // Best text match first when searching; the average or her name breaks ties (and orders everything otherwise).
        const sorted = free
            .filter((g) => (event === 'all' || g.events[event] || !hasScores(g)) && passesPoolFilter(g, more) && !hiddenHere(g))
            // Club scores aren't comparable with college ones, so they come after every college average.
            .sort((a, b) => (sort === 'name' && byLastName(a, b)) || (stat && compareStats(a, b, stat, event, seasonStats, clubHighs)) || (best && (bestOf(b, best)?.total ?? 0) - (bestOf(a, best)?.total ?? 0)) || rating(b) - rating(a) || Number(hasScores(b)) - Number(hasScores(a)) || (hasScores(a) ? 0 : compareClubHighs(clubHighs.get(a.id), clubHighs.get(b.id), event)) || gymcordRank(a) - gymcordRank(b));
        return rankBySearch(sorted, q);
    }, [free, q, event, more, sort, stat, seasonStats, clubHighs, addButtons && selected, justAdded, takenBy]);
    // Gymnasts can be hidden for an injury. Say so when a search is for one of them.
    const hiddenInjured = useMemo(
        () =>
            free && q.trim()
                ? rankBySearch(free.filter((g) => hiddenByInjury(g, more) && !(addButtons && selected.has(g.id))), q)
                : [],
        [free, q, more, addButtons && selected]
    );
    const taken = useMemo(() => (pool ?? []).filter((g) => draftedBy?.has(g.id)).sort(byLastName), [pool, draftedBy]);
    // Picking a school, or searching for one, shows everyone who's gone from it.
    const wholeSchool = useMemo(() => more.schools.length > 0 || (taken.length > 0 && isSchoolSearch([...matches, ...taken], q)), [more.schools, matches, taken, q]);
    const gone = useMemo(() => {
        const here = more.schools.length > 0 ? taken.filter((g) => more.schools.includes(g.team.slug)) : taken;
        return more.schools.length > 0 && !q.trim() ? { found: here, ahead: false } : searchGone(here, matches, q);
    }, [taken, matches, q, more.schools]);
    const goneRef = useRef<HTMLHeadingElement>(null);
    const goneRows = gone.found.length > 0 && (
        <>
        {wholeSchool && <h3 ref={goneRef} tabIndex={-1} className="tr-gone__title">Already drafted ({gone.found.length})</h3>}
        <ul className="tr-pick-list tr-gone" aria-label="Already drafted">
            {gone.found.slice(0, wholeSchool ? undefined : GONE_SHOWN).map((g) => (
                <li key={g.id} className="tr-pick">
                    <SchoolLogo team={g.team} size={26} />
                    <span className="tr-gone__text">
                        <button type="button" className="tr-linkish" onClick={() => onOpen(g)}>
                            {g.firstName} {g.lastName}
                        </button>
                        <span>Drafted by {draftedBy!.get(g.id)}</span>
                    </span>
                    <span className="tr-chip" aria-hidden="true">
                        {draftedBy!.get(g.id) === 'you' ? 'Yours' : 'Taken'}
                    </span>
                </li>
            ))}
        </ul>
        </>
    );
    const list = matches.slice(0, limit);
    /** Someone shown has no college scores, so club highs are in play. */
    const anyClub = list.some((g) => !hasScores(g));
    const heads = stat === 'club' ? list.some((g) => clubHighs.get(g.id)?.level === '10') : undefined;
    const alreadyListed = list.length === 0 && q.trim() ? listed?.(q) : null;

    function add(g: Gymnast) {
        setJustAdded((ids) => new Set(ids).add(g.id));
        onToggle(g);
    }

    return (
        <div className="tr-fa">
            {statsHidden && <p className="tr-fine">{HARD_MODE_NOTE}</p>}
            {poolLimit && (
                <p className="tr-fine">
                    {poolRule(poolLimit, whose)}
                    {oneEach(poolLimit) && myTeam && myTeam.length > 0 ? ', so schools you already have are hidden' : ''}.
                </p>
            )}
            <div className={`tr-fa__filters${statsHidden ? ' tr-fa__filters--row' : ''}`}>
                <SearchBar value={q} onChange={setQ} placeholder="Search by name or school" />
                <div className="tr-fa__row">
                    {!statsHidden && <SegmentedToggle
                        size="sm"
                        value={event}
                        onChange={setEvent}
                        options={[{ value: 'all' as EventPick, label: 'All' }, ...EVENTS.map((e) => ({ value: e as EventPick, label: EVENT_SHORT[e] }))]}
                    />}
                    <InjuredButton value={more} onChange={setMore} />
                    {free && <PoolFilters injuredButton closeWhen={inRoom && drafting} gymnasts={free} value={more} start={DRAFT_ROOM_FILTER} onChange={setMore} total={matches.length} sort={statsHidden ? undefined : { value: isBestSort(sort) && !best ? 'scores' : sort, onChange: setSort, options: !drafts ? undefined : event === 'all' ? DRAFT_SORTS : EVENT_SORTS }} />}
                </div>
                <InjuredMatches matches={hiddenInjured} value={more} onChange={setMore} className="tr-muted" />
                {/* In here so the letters stay in view with the search on phones. */}
                {!inRoom && event === 'all' && <EventHeads gymnasts={list} show={heads} />}
            </div>
            {!free ? (
                <div className="tr-fa__loading">
                    <LoadingIndicator />
                </div>
            ) : alreadyListed ? (
                <>
                    <p className="tr-muted">Already on your list</p>
                    {alreadyListed}
                </>
            ) : list.length === 0 && goneRows ? (
                <>
                    {wholeSchool && <p className="tr-muted">No one left matches.</p>}
                    {goneRows}
                </>
            ) : list.length === 0 ? (
                <p className="tr-muted">{takenBy ? 'No one matches. Try fewer filters.' : addButtons ? 'No one left to add here. Try fewer filters, or look on your list.' : inRoom ? 'No one left matches. Try fewer filters.' : 'No match in the draft pool. Try fewer filters. She may be on another team.'}</p>
            ) : (
                <>
                {gone.ahead && goneRows}
                {wholeSchool && !gone.ahead && goneRows && (
                    <p className="tr-muted tr-gone__jump">
                        {gone.found.length} already drafted.{' '}
                        <button type="button" className="dl-link" onClick={() => { goneRef.current?.scrollIntoView({ block: 'start' }); goneRef.current?.focus({ preventScroll: true }); }}>
                            See who has {gone.found.length === 1 ? 'her' : 'them'}
                        </button>
                    </p>
                )}
                {inRoom && event === 'all' && <EventHeads gymnasts={list} show={heads} />}
                <ul className={`tr-pick-list${drafting ? ' tr-pick-list--drafting' : onSave ? ' tr-pick-list--saving' : ''}`} role={multi && !addButtons ? 'group' : undefined}>
                    {list.map((g) => {
                        const on = selected.has(g.id);
                        if (addButtons) {
                            return (
                                <li key={g.id} className="tr-pick">
                                    <GymnastLine g={g} event={event} aaTotal injuryIcon oneScore={!hasScores(g)} club={clubHighs.get(g.id)} stats={statsFor(g)} best={best} green={drafts} onOpen={onOpen} />
                                    {on ? (
                                        <span className="tr-pick__added">Added</span>
                                    ) : takenBy?.has(g.id) ? (
                                        <span className="tr-pick__added" title={`On ${takenBy.get(g.id)}`}>
                                            Taken
                                        </span>
                                    ) : (
                                        <button type="button" className="tr-pick__add" disabled={full} aria-label={`Add ${g.firstName} ${g.lastName}`} onClick={() => add(g)}>
                                            Add
                                        </button>
                                    )}
                                </li>
                            );
                        }
                        // In a draft between your turns, or for a host without a team: a tap shows her stats.
                        if ((onSave || inRoom) && !drafting) {
                            const saved = Boolean(draftList?.has(g.id));
                            const name = `${g.firstName} ${g.lastName}`;
                            return (
                                <li key={g.id} className="tr-pick tr-pick--split">
                                    {/* Her name is the button for keyboards and screen readers. This makes the rest of the row work too. */}
                                    <button type="button" className="tr-pick__hit" tabIndex={-1} aria-hidden="true" onClick={() => onOpen(g)} />
                                    <GymnastLine g={g} event={event} aaTotal injuryIcon oneScore={!hasScores(g)} club={clubHighs.get(g.id)} stats={statsFor(g)} best={best} green={drafts} onOpen={onOpen} />
                                    {onSave && (
                                        <button
                                            type="button"
                                            className={`tr-pick__save${saved ? ' tr-pick__save--on' : ''}`}
                                            aria-pressed={saved}
                                            aria-label={`${name} on your draft list`}
                                            title={saved ? 'Take off draft list' : 'Add to draft list'}
                                            onClick={() => onSave(g)}
                                        >
                                            <DraftIcon name={saved ? 'bookmark' : 'bookmarkOutline'} size={22} />
                                        </button>
                                    )}
                                </li>
                            );
                        }
                        return (
                            <PickRow
                                key={g.id}
                                g={g}
                                event={event}
                                green={drafts}
                                best={best}
                                on={on}
                                mark={drafting ? 'draft' : multi ? 'box' : 'round'}
                                verb={drafting ? 'Draft' : 'Choose'}
                                listed={draftList?.has(g.id)}
                                club={clubHighs}
                                stats={statsFor(g)}
                                onToggle={() => onToggle(g)}
                                onOpen={onOpen}
                            />
                        );
                    })}
                </ul>
                </>
            )}
            {matches.length > list.length && (
                <button type="button" className="tr-more" onClick={() => setLimit((n) => n + 60)}>
                    Show more ({matches.length - list.length} left)
                </button>
            )}
            {(list.length > 0 || !goneRows) && (
                <p className="tr-fine">
                    {q.trim() ? 'Best matches first, then sorted by' : 'Sorted by'}{' '}
                    {sort === 'name'
                        ? 'last name, A to Z.'
                        : loadingStats
                        ? 'average while the other scores load.'
                        : best
                        ? best === 1 ? 'highest event average.' : `best ${best} event averages added up. Gymnasts with fewer events come after.`
                        : stat === 'club'
                        ? `${event !== 'all' ? EVENT_SHORT[event] : 'all-around'} Level 10 high${event === 'all' ? ', then best event' : ''}. Gymnasts without one come after, by average.`
                        : stat
                        ? `${event !== 'all' ? `${EVENT_SHORT[event]} ${STAT_WORDS[stat].one}` : `all-around: event ${STAT_WORDS[stat].many} added up`}.${stat === 'nqs' ? ' Gymnasts without an NQS come after, by average.' : anyClub ? ' Gymnasts without college scores come after, by Level 10 high.' : ''}`
                        : !anyClub || list.some(hasScores)
                        ? `${event !== 'all' ? `${EVENT_SHORT[event]} average` : 'all-around: event averages added up'}.${anyClub ? ` Gymnasts without college scores come after, by ${event !== 'all' ? `${EVENT_SHORT[event]} ` : ''}Level 10 high.` : ''}`
                        : event !== 'all'
                          ? `${EVENT_SHORT[event]} Level 10 high.`
                          : 'Level 10 high: all-around first, then single events.'}
                </p>
            )}
            {list.length > 0 && !gone.ahead && goneRows}
        </div>
    );
}

function DropPicker({
    title,
    roster,
    mate,
    rosterSize,
    placeholders,
    value,
    onPick,
    onClose
}: {
    title: string;
    roster: Gymnast[];
    /** The one who has to go, because she's from the same school and the league allows one. */
    mate?: Gymnast;
    rosterSize: number;
    placeholders: boolean;
    value: number | null;
    onPick: (id: number | null) => void;
    onClose: () => void;
}) {
    const [pick, setPick] = useState<number | null>(mate?.id ?? value);
    const stats = useGymnastSheet();
    const canSkip = !mate && roster.length < rosterSize;
    return (
        <>
        <Dialog
            open
            onClose={stats.under(onClose)}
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
            {mate && <SameSchool mate={mate} />}
            <DropList roster={mate ? [mate] : roster} canSkip={canSkip} placeholders={placeholders} value={pick} onChange={setPick} onOpen={stats.open} />
        </Dialog>
        {stats.sheet}
        </>
    );
}

/** Why there's only one gymnast to choose from. */
function SameSchool({ mate }: { mate: Gymnast }) {
    return (
        <p className="tr-rule-note">
            Each team can have one gymnast per school, and you have {mate.firstName} {mate.lastName} from {mate.team.shortName}. She’s the one who would go.
        </p>
    );
}

function DropList({ roster, canSkip, placeholders, value, onChange, onOpen }: { roster: Gymnast[]; canSkip: boolean; placeholders: boolean; value: number | null; onChange: (id: number | null) => void; onOpen: (g: Gymnast, pick?: SheetPick) => void }) {
    const sorted = roster; // already in drop order: fewest points for this team first
    return (
        <ul className="tr-pick-list">
            {canSkip && (
                <li>
                    <button type="button" className={`tr-pick${value === null ? ' tr-pick--on' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>
                        <span className="tr-pick__mark" aria-hidden="true" />
                        <span className="tr-g__name">{placeholders ? 'A placeholder' : 'Nobody. I have an open spot'}</span>
                    </button>
                </li>
            )}
            {sorted.map((g) => (
                <PickRow key={g.id} g={g} on={value === g.id} mark="round" verb="Drop" drop showPts onToggle={() => onChange(g.id)} onOpen={onOpen} />
            ))}
        </ul>
    );
}

/** The two steps of a claim or request. Tap either to go there; the second opens once someone is chosen. */
export function ClaimSteps({ step, second, ready, onStep }: { step: 1 | 2; second: string; ready: boolean; onStep: (step: 1 | 2) => void }) {
    return (
        <div className="tr-steps" role="group" aria-label="Steps">
            <button type="button" className={step === 1 ? 'on' : undefined} aria-current={step === 1 ? 'step' : undefined} onClick={() => onStep(1)}>
                <span>1 Add</span>
            </button>
            <button type="button" className={step === 2 ? 'on' : undefined} aria-current={step === 2 ? 'step' : undefined} disabled={!ready} onClick={() => onStep(2)}>
                <span>2 {second}</span>
            </button>
        </div>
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
    const stats = useGymnastSheet();
    const feedback = useDialogFeedback('waiver claim');
    const myPool = usePoolFor(membership.league.poolLimit, membership.leagueId, membership.userId);
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step]);
    const [add, setAdd] = useState<Gymnast | null>(null);
    const mate = add ? schoolmate(membership.league.poolLimit, add, myRoster) : undefined;
    const [picked, setDrop] = useState<number | null>(null);
    const drop = mate?.id ?? picked;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const canSkip = !mate && myRoster.length < membership.league.rosterSize;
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
        <>
        <Dialog
            open
            size="lg"
            onClose={feedback.under(stats.under(onClose))}
            title={step === 1 ? 'Who do you want?' : 'Who would you drop?'}
            actions={
                <>
                    {feedback.button}
                    {step === 1 ? (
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
                                {busy ? 'Saving' : 'Make claim'}
                            </Button>
                        </>
                    )}
                </>
            }
        >
            <ClaimSteps step={step} second="Drop" ready={Boolean(add)} onStep={setStep} />
            {/* Kept in place so a search or filter is still there when you come back. */}
            <div hidden={step !== 1}>
                <FreeAgentPicker rostered={rostered} poolLimit={myPool} selected={new Set(add ? [add.id] : [])} onToggle={(g) => setAdd((cur) => (cur?.id === g.id ? null : g))} onOpen={stats.open} />
            </div>
            {step === 2 && (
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
                            {dropG ? <GymnastLine g={dropG} /> : <span className="tr-muted">{canSkip ? (membership.league.placeholders ? 'Placeholder' : 'Open spot') : 'Pick someone below'}</span>}
                        </div>
                    </div>
                    {mate && <SameSchool mate={mate} />}
                    <DropList roster={mate ? [mate] : myRoster} canSkip={canSkip} placeholders={membership.league.placeholders} value={drop} onChange={setDrop} onOpen={stats.open} />
                    <p className="tr-fine">
                        {nextRank > 1 ? `This will be your number ${nextRank} choice. You can reorder your claims later. ` : ''}Your roster only changes if you win the claim.
                    </p>
                    {error && <p className="tr-error">{error}</p>}
                </>
            )}
        </Dialog>
        {stats.sheet}
        {feedback.form}
        </>
    );
}

// ---------------------------------------------------------------------------

const KIND_LABEL: Record<TxKind, string> = {
    add: 'Add',
    drop: 'Drop',
    waiver: 'Waiver',
    trade: 'Trade',
    commissioner: 'League host',
    autodraft: 'Autodraft',
    rules: 'Rules',
    left: 'Team left',
    draft_canceled: 'Canceled draft'
};

type HistoryFilter = 'all' | 'waiver' | 'trade' | 'moves';

function HistoryPanel({ history, teamById, myMemberId, hostId }: { history: Transaction[]; teamById: Map<number, LeagueTeam>; myMemberId: number; hostId: string }) {
    const [filter, setFilter] = useState<HistoryFilter>('all');
    const [mine, setMine] = useState(false);
    const hosts = hostAtEach(history, hostId);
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
                        { value: 'moves' as HistoryFilter, label: 'Adds and drops' }
                    ]}
                />
                <Switch on={mine} onChange={setMine}>
                    Only my team
                </Switch>
            </div>
            {shown.length === 0 ? (
                <p className="tr-card tr-muted">{history.length === 0 ? 'Nothing here yet. Roster changes after the draft and changes to the league rules show up here.' : 'Nothing matches.'}</p>
            ) : (
                <ol className="tr-timeline">
                    {shown.map((t) => {
                        const byTeam = new Map<string, typeof t.items>();
                        for (const i of t.items) {
                            const k = `${i.memberId ?? 'x'}|${i.teamName}`;
                            byTeam.set(k, [...(byTeam.get(k) ?? []), i]);
                        }
                        const partnerSwap = t.kind === 'trade' && t.note === PARTNER_SWAP && byTeam.size === 2;
                        const change = t.changes.length > 0 ? changeSummary(t, hosts.get(t.id) ?? hostId) : null;
                        return (
                            <li key={t.id} className={`tr-tx tr-tx--${t.kind}`}>
                                <div className="tr-tx__head">
                                    <span className={`tr-chip tr-chip--${t.kind}`}>{partnerSwap ? PARTNER_SWAP : t.kind === 'autodraft' && t.note ? t.note : KIND_LABEL[t.kind]}</span>
                                    <time className="tr-muted">{formatWhen(t.createdAt)}</time>
                                    {t.kind !== 'draft_canceled' && (t.items.length > 0 || t.changes.some((c) => c.what === 'up_count' || c.what === 'count_score')) && (
                                        <span className="tr-week">Counts from Week {effectiveWeek(t.createdAt)}</span>
                                    )}
                                </div>
                                {change && (
                                    <div className="tr-tx__change">
                                        {change.text}
                                        {change.list.length > 0 && <ul>{change.list.map((c) => <li key={c}>{c}</li>)}</ul>}
                                    </div>
                                )}
                                {t.items.length > 0 && <div className="tr-tx__teams">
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
                                                                <span className="dotted">
                                                                    <span>{i.gymnast.name}</span>
                                                                    <span className="tr-muted">{i.gymnast.school}</span>
                                                                </span>
                                                            </li>
                                                        ))}
                                                </ul>
                                            </div>
                                        );
                                    })}
                                </div>}
                                {t.note && t.kind !== 'autodraft' && !partnerSwap && <p className="tr-tx__note">“{t.note}”</p>}
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}

// ---------------------------------------------------------------------------

/** Teams about to be removed, and removed ones the host can bring back. */
function InactiveTeams({ leagueId, teams, week, onChanged }: { leagueId: number; teams: InactiveTeam[]; week: number; onChanged: () => void }) {
    const toast = useToast();
    const [asking, setAsking] = useState<InactiveTeam | null>(null);
    const [busy, setBusy] = useState(false);
    const late = teams.filter((t) => !t.removed);
    const gone = teams.filter((t) => t.removed);
    const r = asking?.removed;

    async function bringBack() {
        if (!r) return;
        setBusy(true);
        try {
            const { back, total, left } = await restoreTeam(r.id);
            toast(left ? 'They can join the league again.' : `${asking.teamName} is back with ${back} of ${total} gymnasts.`, 'success');
            setAsking(null);
            syncDiscord(leagueId);
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="tr-card">
            <div className="tr-card__head">
                <h2>{late.length > 0 ? 'Inactive teams' : gone.some((t) => t.memberId !== null || t.removed!.byHost) ? 'Removed teams' : 'Teams that left'}</h2>
            </div>
            {late.length > 0 && (
                <p className="tr-muted">
                    Missed 2 or more weeks in a row: {late.map((t) => t.teamName).join(', ')}. After 3 missed weeks and 6 days of warning, a team is removed, unless it has a Week {week} lineup by then.
                </p>
            )}
            {gone.map((t) => (
                <div key={t.removed!.id} className="tr-card__head">
                    <p className="tr-muted">
                        <strong>{t.teamName}</strong> {t.memberId === null && !t.removed!.byHost ? 'left the league' : 'was removed'} {formatWhen(t.removed!.at)}.{' '}
                        {t.memberId === null ? 'The player can’t rejoin unless you allow it.' : `${t.removed!.stillFree} of ${t.removed!.gymnasts} gymnasts are still in the draft pool.`}
                    </p>
                    <Button variant="secondary" onClick={() => setAsking(t)}>
                        {t.memberId === null ? 'Let them rejoin' : 'Bring back'}
                    </Button>
                </div>
            ))}
            <Dialog
                open={Boolean(asking)}
                onClose={() => !busy && setAsking(null)}
                title={asking?.memberId === null ? `Let ${asking.teamName} rejoin?` : `Bring back ${asking?.teamName}?`}
                actions={
                    <>
                        <Button variant="tertiary" disabled={busy} onClick={() => setAsking(null)}>
                            Not now
                        </Button>
                        <Button disabled={busy} onClick={bringBack}>
                            {asking?.memberId === null ? 'Let them rejoin' : 'Bring back'}
                        </Button>
                    </>
                }
            >
                <p>
                    {asking?.memberId === null
                        ? 'They can join with the invite code again and start with an empty roster.'
                        : r && r.stillFree < r.gymnasts
                          ? `The team gets ${r.stillFree} of its ${r.gymnasts} gymnasts back. The rest are on other teams now and stay there.`
                          : 'The team gets all of its gymnasts back.'}
                </p>
            </Dialog>
        </section>
    );
}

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
    const { phase, now, season } = useSeason();
    const waiversOpen = now.getTime() >= waiversOpenAt(league, season).getTime();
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
    useRefresh(async () => load());

    const totalPending = Object.values(counts).reduce((a, b) => a + b, 0);

    async function runNow() {
        setRunning(true);
        try {
            const r = await processWaiversNow(league.id, requestId.current);
            toast(
                r.repeat ? 'Those waivers already ran.' : r.awarded === 0 ? 'Waivers ran. Nobody won a claim.' : `Waivers ran. ${r.awarded} claim${r.awarded === 1 ? '' : 's'} won.`,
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
                    <h2>Change a roster</h2>
                    <Button onClick={() => setMoveOpen(true)}>Make a move</Button>
                </div>
                <p className="tr-muted">
                    Swap, add or drop a gymnast on any team. The whole league sees the move and your note in History.
                </p>
            </section>

            {league.tradeMode === 'waiver' && phase !== 'postseason' && !waiversOpen && (
                <section className="tr-card">
                    <h2 className="tr-h2">Waivers</h2>
                    <p className="tr-muted">Claims open when Week {league.waiverStartWeek - 1} locks, {formatLock(waiversOpenAt(league, season))}.</p>
                </section>
            )}
            {league.tradeMode === 'waiver' && phase !== 'postseason' && waiversOpen && (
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
                            Run now
                        </Button>
                    </div>
                    <p className="tr-muted">
                        {totalPending} pending claim{totalPending === 1 ? '' : 's'}.{' '}
                        {last?.finishedAt
                            ? `Last run ${formatWhen(last.finishedAt)}${last.manual ? ' by the league host' : ''}: ${last.awarded} won.`
                            : "Waivers haven't run yet."}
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
                    <p className="tr-fine">You can see how many claims each team has, but not who they're for.</p>
                </section>
            )}

            <Dialog
                open={confirm}
                onClose={() => !running && setConfirm(false)}
                title="Run waivers now?"
                actions={
                    <>
                        <Button variant="tertiary" disabled={running} onClick={() => setConfirm(false)}>
                            Not now
                        </Button>
                        <Button disabled={running} onClick={runNow}>
                            {running ? 'Running' : 'Run waivers'}
                        </Button>
                    </>
                }
            >
                <p>
                    {totalPending === 0 ? 'There are no pending claims, so nothing will change.' : `This settles ${totalPending === 1 ? 'the 1 pending claim' : `all ${totalPending} pending claims`} now, in waiver order. Rosters change right away and you can't undo it.`}
                </p>
            </Dialog>

            {moveOpen && (
                <MoveDialog
                    leagueId={league.id}
                    rosterSize={league.rosterSize}
                    poolLimit={league.poolLimit}
                    teams={teams}
                    rostered={rostered}
                    onClose={() => setMoveOpen(false)}
                    onDone={() => {
                        setMoveOpen(false);
                        toast('Roster changed', 'success');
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
    rosterSize,
    poolLimit,
    teams,
    rostered,
    onClose,
    onDone
}: {
    leagueId: number;
    rosterSize: number;
    poolLimit: PoolLimit;
    teams: LeagueTeam[];
    rostered: Map<number, number>;
    onClose: () => void;
    onDone: () => void;
}) {
    const [a, setA] = useState<number>(teams[0]?.memberId ?? 0);
    const stats = useGymnastSheet();
    const feedback = useDialogFeedback('host move');
    // The team's own pool: in a leftover league, everyone's is different.
    const teamPool = usePoolFor(poolLimit, leagueId, teams.find((t) => t.memberId === a)?.userId);
    // One part at a time, so there's only ever one list to scroll.
    const [part, setPart] = useState<'drop' | 'add' | 'note'>('drop');
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [part]);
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
    const clash = schoolClash(poolLimit, rosterA.filter((g) => !fromA.has(g.id)), Array.from(fromB.values()));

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
        <>
        <Dialog
            open
            size="lg"
            onClose={feedback.under(stats.under(onClose))}
            title="Make a roster move"
            actions={
                <>
                    {feedback.button}
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    {part === 'note' ? (
                        <Button disabled={busy || empty || !!over || !!clash || note.trim().length < 3} onClick={submit}>
                            {busy ? 'Saving' : 'Make move'}
                        </Button>
                    ) : (
                        <Button onClick={() => setPart(part === 'drop' ? 'add' : 'note')}>Next</Button>
                    )}
                </>
            }
        >
            <div className="tr-steps" role="group" aria-label="Steps">
                {(
                    [
                        ['drop', `1 Drop${fromA.size ? ` (${fromA.size})` : ''}`],
                        ['add', `2 Add${fromB.size ? ` (${fromB.size})` : ''}`],
                        ['note', '3 Note']
                    ] as const
                ).map(([key, label]) => (
                    <button key={key} type="button" className={part === key ? 'on' : undefined} aria-current={part === key ? 'step' : undefined} onClick={() => setPart(key)}>
                        <span>{label}</span>
                    </button>
                ))}
            </div>
            <div className="tr-move">
                <div className="tr-move__side" hidden={part !== 'drop'}>
                    <p className="tr-kicker">Team</p>
                    <Dropdown options={teamOpts} value={String(a)} onChange={(v) => setA(Number(v))} />
                    <p className="tr-fine">Pick who leaves {aName}, if anyone.</p>
                    <ul className="tr-pick-list tr-pick-list--short">
                        {rosterA.map((g) => (
                            <PickRow key={g.id} g={g} on={fromA.has(g.id)} mark="box" verb="Remove" onToggle={() => toggleA(g.id)} onOpen={stats.open} />
                        ))}
                    </ul>
                </div>
                <div className="tr-move__side" hidden={part !== 'add'}>
                    <p className="tr-kicker">Draft pool</p>
                    <p className="tr-fine">{b === FREE ? `Pick who joins ${aName}.` : `Pick who leaves ${bName}.`}</p>
                    {b === FREE ? (
                        <FreeAgentPicker rostered={rostered} poolLimit={teamPool} whose="this player’s" selected={new Set(fromB.keys())} onToggle={toggleB} onOpen={stats.open} multi />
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

            <div hidden={part !== 'note'}>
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
                                Back to the draft pool:{' '}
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
                    {clash && <p className="tr-error">{clash}</p>}
                </div>
                <TextField label="Note for the league (required)" value={note} onChange={setNote} multiline rows={2} placeholder="e.g. Injury replacement, approved in Discord" />
            </div>
            {error && <p className="tr-error">{error}</p>}
        </Dialog>
        {stats.sheet}
        {feedback.form}
        </>
    );
}
