import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Heading, LoadingIndicator, SignInWithDiscordButton, Text } from 'gymcord-design-system';
import { DraftIcon } from '../components/DraftIcons';
import { TeamTotals, TotalsBar } from '../components/DraftBoard';
import { GymnastSheet } from '../components/GymnastSheet';
import { LoginHelp } from '../components/LoginHelp';
import { SchoolLogo } from '../components/SchoolLogo';
import { gymnastItem, MiniWheel, schoolItem, themeItem, WatchWheel } from '../components/SpinWheel';
import { points, usePotentialChoice, type PotentialChoice } from '../components/ScoringPotential';
import { TeamBadge } from '../components/TeamBadge';
import { WhoIsWho } from '../components/WhoIsWho';
import { oneOf, useKept } from '../lib/kept';
import { api, type Gymnast } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { forWheel, inPool, joinParts, partsOf } from '../lib/draftPool';
import { groupLabel, leagueGroups } from '../lib/groups';
import { StatsHiddenProvider, useStatsHidden } from '../lib/hardMode';
import { EVENTS, EVENT_LONG, EVENT_SHORT } from '../lib/lineups';
import { teamForPick, totalPicks, type DraftState } from '../lib/liveDraft';
import { setPendingWatch } from '../lib/pendingJoin';
import { teamPotential, teamTotals, type TeamTotal } from '../lib/potential';
import { useRefresh } from '../lib/refresh';
import { formatCountdownClock, formatLock } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useNow } from '../lib/useNow';
import { usePinned } from '../lib/usePinned';
import { useWatchedDraft, type WatchedDraft, type WatchedLeague } from '../lib/useWatchedDraft';
import { onWheel, schoolsOf, sitsOut, useSpinShow, OWN_THEME_SHORT, WHEEL_SHORT } from '../lib/wheel';
import { listless, roundName, roundOf, themeAt, themesBy, unspun, wheelAt } from '../lib/roundThemes';
import { RoundsSheet, SeeRounds, ThemeLine } from '../components/DraftRounds';
import { DRAFT_ORDER_OPTIONS } from './CreateLeague';
import { Board, PickLog, SidesLine, TeamPanel, TurnClock, UpNext, type Side } from './LiveDraft';
import { FreeAgentPicker } from './Trades';
import { aliasGymnasts, aliasNames, AliasNamesProvider, watchedAliases } from '../lib/aliases';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';
import '../styles/slow-draft.css';
import '../styles/watch-draft.css';

/** Nobody here has a team in the draft. */
const NO_TEAM = 0;

/** /watch/:code, the spec link: someone else's live draft, just to look at. */
export function WatchDraft() {
    const { code = '' } = useParams<{ code: string }>();
    const { user, loading, signInWithDiscord } = useAuth();
    if (loading) return <Loading />;
    if (user) return <Watch key={code} code={code} />;
    return (
        <main className="page-narrow">
            <Card elevation="raised">
                <div className="wizard-panel">
                    <Heading level={2}>Log in to watch this draft</Heading>
                    <Text>Spec mode is for members of the Gymcord Discord. You don’t need to be in the league.</Text>
                    <SignInWithDiscordButton
                        label="Log in with Discord"
                        onClick={() => {
                            setPendingWatch(code);
                            signInWithDiscord();
                        }}
                    />
                    <LoginHelp />
                </div>
            </Card>
        </main>
    );
}

const Loading = () => (
    <div className="full-page-loader">
        <LoadingIndicator />
    </div>
);

function Watch({ code }: { code: string }) {
    const navigate = useNavigate();
    const { draft, problem, retry } = useWatchedDraft(code);
    const [everyone, setEveryone] = useState<Gymnast[] | null>(null);
    const [failed, setFailed] = useState(false);
    const load = useCallback(async () => {
        try {
            setEveryone((await api.gymnasts({})).gymnasts);
            setFailed(false);
        } catch (e) {
            setFailed(true);
            throw e;
        }
    }, []);
    const found = draft !== null && draft.mine === null;
    useEffect(() => {
        if (found) load().catch(() => {});
    }, [found, load]);
    useRefresh(async () => {
        if (failed) await load();
    });

    if (problem === 'gone' || problem === 'off')
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={2}>{problem === 'gone' ? 'This spec link doesn’t work' : 'Spec mode is off right now'}</Heading>
                        <Text>{problem === 'gone' ? 'The league host may have turned it off. Ask them for a new one.' : 'Try the link again later.'}</Text>
                        <Button onClick={() => navigate('/home')}>Go to my leagues</Button>
                    </div>
                </Card>
            </main>
        );
    if (problem === 'failed' || (failed && !everyone))
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel" data-load-failed>
                        <Heading level={2}>Couldn’t open the draft</Heading>
                        <Text>Check your connection and try again.</Text>
                        <Button onClick={() => (problem ? retry() : void load().catch(() => {}))}>Try again</Button>
                    </div>
                </Card>
            </main>
        );
    // Players get their own draft room, where they can pick.
    if (draft?.mine) return <Navigate to={`/leagues/${draft.mine}/draft`} replace />;
    if (!draft || !everyone) return <Loading />;
    if (draft.s.phase === 'lobby') return <Waiting draft={draft} />;
    return (
        <StatsHiddenProvider value={draft.s.phase !== 'done' && (draft.league.aliases ? 'aliases' : draft.league.hard_mode && 'hard')}>
            <WatchRoom draft={draft} everyone={everyone} />
        </StatsHiddenProvider>
    );
}

const Bar = ({ name }: { name?: string }) => (
    <div className="ld-bar wd-bar">
        <Link to="/home" className="ld-back">
            ‹ My leagues
        </Link>
        <span className="wd-tag">
            {name && <h1 title={name}>{name}</h1>}
            <span className="tr-chip">Spec mode</span>
        </span>
    </div>
);

const groupsOf = (league: WatchedLeague, s: DraftState) => {
    const teams = s.teams.map((t) => ({ memberId: t.id, ownerName: t.name, group: t.group ?? null }));
    const groups = leagueGroups({ format: league.format, sideNames: league.side_names, placedBy: 'players' }, teams);
    return { groups, label: new Map(teams.map((t) => [t.memberId, groupLabel(groups, teams, t.memberId)] as const)) };
};

/** Before the start. The draft shows up here by itself. */
function Waiting({ draft: { s, league, startAt } }: { draft: WatchedDraft }) {
    const time = useNow();
    const left = startAt === null ? null : startAt - time;
    const due = left !== null && left <= 0;
    const { label } = groupsOf(league, s);
    return (
        <main className="page ld wd">
            <Bar />
            <section className="dw-hero" aria-label="Draft">
                <h1 className="tr-title wd-name">{league.name}</h1>
                <div className="dw-hero__stats">
                    <div className="dw-hero__time">
                        <h2>{due || left === null ? (s.slow ? 'Slow draft' : 'Live draft') : 'Draft starts in'}</h2>
                        <strong role="timer">{left === null ? 'No time yet' : due ? 'Starting soon' : formatCountdownClock(left)}</strong>
                    </div>
                </div>
                <p className="tr-meta">
                    {startAt !== null && !due && `${formatLock(new Date(startAt))}. `}
                    {due && !s.slow ? 'It starts when the league host is ready. ' : ''}Keep this page open, and the draft shows up here when it starts.
                </p>
            </section>
            <div className="wd-wait">
                <section className="tr-card">
                    <div className="tr-card__head">
                        <h2>
                            Players <span className="tr-muted">{s.teams.length}</span>
                        </h2>
                    </div>
                    <ol className={s.random ? 'lw-players' : 'ls-order'}>
                        {s.teams.map((t, i) => (
                            <li key={t.id}>
                                {!s.random && <span className="ls-order__n">{i + 1}</span>}
                                <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                <span className="ls-order__name" title={t.name}>
                                    {t.name}
                                    {label.get(t.id) && <small className="ld-with">{label.get(t.id)}</small>}
                                </span>
                            </li>
                        ))}
                    </ol>
                </section>
                <section className="tr-card lw-rules">
                    <h2>Draft rules</h2>
                    <dl>
                        {(s.wheel || s.themesOwn) && (
                            <div>
                                <dt>Picking</dt>
                                <dd>{s.wheel ? WHEEL_SHORT[s.wheel] : OWN_THEME_SHORT}</dd>
                            </div>
                        )}
                        {s.themes && (
                            <div>
                                <dt>{s.themesOwn ? 'Themes' : 'Theme rounds'}</dt>
                                <dd>
                                    <SeeRounds themes={s.themes} by={themesBy(s)} size={s.rounds} />
                                </dd>
                            </div>
                        )}
                        <div>
                            <dt>Team order</dt>
                            <dd>{s.random ? 'Random' : 'Set by the league host'}</dd>
                        </div>
                        <div>
                            <dt>Turn order</dt>
                            <dd>{DRAFT_ORDER_OPTIONS.find((o) => o.value === s.order)?.label}</dd>
                        </div>
                        <div>
                            <dt>Time for each pick</dt>
                            <dd>{s.slow ? 'Up to 12 hours' : `${s.seconds} seconds`}</dd>
                        </div>
                        <div>
                            <dt>Rounds</dt>
                            <dd>{s.rounds}</dd>
                        </div>
                    </dl>
                </section>
            </div>
        </main>
    );
}

type Tab = 'who' | 'board' | 'pool' | 'teams';
const TABS = [
    { value: 'board', label: 'Draft board', short: 'Board', icon: 'board' },
    { value: 'pool', label: 'Draft pool', short: 'Draft pool', icon: 'pool' },
    { value: 'teams', label: 'Teams', short: 'Teams', icon: 'teams' }
] as const;
/** After a draft of aliases: who they all were comes first, and nobody needs the draft pool anymore. */
const TABS_REVEALED = [{ value: 'who', label: 'Who’s who', short: 'Who’s who', icon: 'mask' }, TABS[0], TABS[2]] as const;

function WatchRoom({ draft: { s: now, league, offline }, everyone }: { draft: WatchedDraft; everyone: Gymnast[] }) {
    // This page only asks now and then, so it hears about a spin late. The pick can be in already, and then it waits until the wheel has stopped.
    const fresh = now.slow ? 80_000 : 20_000;
    const show = useSpinShow(now.spin, true, fresh);
    const s = useMemo((): DraftState => (show && now.picks.length > show.spin.n ? { ...now, phase: 'live', picks: now.picks.slice(0, show.spin.n), endsAt: null, pausedMs: null } : now), [now, show]);
    const wheel = wheelAt(s, s.picks.length);
    const ready = Boolean(listless(s) && s.readyOnly);
    const themeShow = useSpinShow(now.themeSpin, !show && now.themeSpin?.n === now.picks.length, fresh);
    const round = roundOf(s, s.picks.length);
    const theme = s.phase === 'live' && !(themeShow && !themeShow.landed) ? themeAt(s, s.picks.length) : null;
    const [roundsOpen, setRoundsOpen] = useState(false);
    const season = useSeason();
    const phone = useMediaQuery(MOBILE_QUERY);
    const wide = useMediaQuery('(min-width: 960px)');
    const statsHidden = useStatsHidden();
    const revealed = Boolean(league.aliases) && s.phase === 'done';
    const [tab, setTab] = useKept<Tab>('tab', revealed ? 'who' : 'board', oneOf('board', 'pool', 'teams', ...(revealed ? ['who'] : [])));
    // The last pick is in, so everyone watching finds out.
    const wasRevealed = useRef(revealed);
    useEffect(() => {
        if (!revealed || wasRevealed.current) return;
        wasRevealed.current = true;
        setTab('who');
        // They can be far down the board.
        window.scrollTo(0, 0);
    }, [revealed]);
    /** The team that's open on the Teams tab. Null shows only the list of teams. */
    const [team, setTeam] = useState<number | null>(null);
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    const pinRef = useRef<HTMLDivElement>(null);
    const markRef = useRef<HTMLDivElement>(null);
    const { small, listTop } = usePinned(pinRef, markRef, true);

    // In a leftover league each player's own other teams are left out for them. Everyone can still be drafted by someone.
    const limit = useMemo(() => joinParts({ ...partsOf(league.pool_limit), leftovers: false }), [league.pool_limit]);
    const aliases = useMemo(() => (league.aliases ? watchedAliases(league.aliases) : null), [league.aliases]);
    const names = useMemo(() => aliasNames(aliases), [aliases]);
    const pool = useMemo(() => (aliases ? aliasGymnasts(aliases) : everyone.filter((g) => inPool(g, limit))), [everyone, limit, aliases]);
    // Aliases during the draft, and who they were at the end.
    const byId = useMemo(() => new Map([...everyone, ...(aliases ? pool : [])].map((g) => [g.id, g])), [everyone, pool, aliases]);
    const teamById = useMemo(() => new Map(s.teams.map((t) => [t.id, t])), [s.teams]);
    const taken = useMemo(() => new Map(s.picks.map((p) => [p.gymnastId, p.teamId])), [s.picks]);
    /** Without anyone the wheel leaves out, unless nobody else is left. */
    const shownLimit = useMemo(() => (pool.some((g) => !taken.has(g.id) && !sitsOut(g)) ? forWheel(limit, ready) : limit), [pool, taken, limit, ready]);
    const draftedBy = useMemo(() => new Map(s.picks.map((p) => [p.gymnastId, teamById.get(p.teamId)?.name ?? 'another team'])), [s.picks, teamById]);
    const rosterOf = useCallback((id: number) => s.picks.flatMap((p) => (p.teamId === id ? byId.get(p.gymnastId) ?? [] : [])), [s.picks, byId]);
    const { groups, label } = useMemo(() => groupsOf(league, s), [league, s]);
    const choice = usePotentialChoice(limit, pool);

    const n = s.picks.length;
    const live = s.phase === 'live';
    const paused = live && s.pausedMs != null;
    const onClock = live ? teamForPick(s, n) : null;
    const totals = statsHidden ? null : teamTotals(s.teams.map((t) => t.id), rosterOf, league.count_score, choice.scores, !live);
    const sides: Side[] =
        statsHidden || groups.format !== 'versus'
            ? []
            : groups.groups
                  .map(({ id, name }) => ({ id, name, mine: false, teams: s.teams.filter((t) => groups.of[t.id] === id).map((t) => ({ team: t, roster: rosterOf(t.id), name: t.name })) }))
                  .filter((x) => x.teams.length > 0);

    function open(next: Tab) {
        if (next === 'teams' && tab === 'teams') setTeam(null);
        setTab(next);
        if (small) window.scrollTo(0, listTop());
    }

    const last = n > 0 ? s.picks[n - 1] : null;
    const lastG = last && byId.get(last.gymnastId);
    const lastTeam = last && teamById.get(last.teamId);
    /** Someone has spun for this turn: a small wheel while it turns, then where it landed. */
    const spinning = live && !paused && s.spin && (wheel === 'gymnast' ? show : s.spin.n === n) ? s.spin : null;
    const spun = spinning && (!show || show.landed) ? spinning : null;
    const spunSchool = spun && everyone.find((g) => g.team.id === spun.schoolId)?.team;
    const spunName = spun?.gymnastId != null ? byId.get(spun.gymnastId) : null;
    const turn = !live ? 'Draft finished' : paused ? 'Draft paused' : `${onClock?.name} is up`;
    const themeSpinning = live && !paused && (unspun(s, n) || themeShow);
    /** What was on the wheel that's turning. */
    const wheelItems = useMemo(() => {
        if (!show) return [];
        if (show.spin.gymnastId == null) return schoolsOf(everyone.filter((g) => show.spin.options.includes(g.team.id))).map(schoolItem);
        const left = onWheel(pool.filter((g) => !taken.has(g.id)), ready);
        return [...left, ...everyone.filter((g) => g.id === show.spin.gymnastId && !left.includes(g))].map(gymnastItem);
    }, [show, everyone, pool, taken, ready]);
    const wheelItemOf = useCallback(
        (id: number) => {
            if (show?.spin.gymnastId != null) return byId.has(id) ? gymnastItem(byId.get(id)!) : undefined;
            const team = everyone.find((g) => g.team.id === id)?.team;
            return team && schoolItem(team);
        },
        [show, byId, everyone]
    );
    const themeOf = useCallback((i: number) => themeItem(i, roundName(s.themes?.[i])), [s.themes]);
    const themeItems = useMemo(() => (themeShow ? themeShow.spin.options.map((i) => themeItem(i, roundName(s.themes?.[i]))) : []), [themeShow, s.themes]);

    const sheetTeam = sheet ? draftedBy.get(sheet.id) : undefined;
    // On a computer there's room for a team beside the list, so whoever is up starts there.
    const openTeam = team ?? (wide ? onClock?.id ?? s.teams[0]?.id ?? null : null);
    const totalsBar = totals && <TotalsBar choice={choice} countScore={league.count_score} />;

    return (
        <AliasNamesProvider value={names}>
        <main className="page ld ld--room wd">
            {roundsOpen && <RoundsSheet s={s} round={round} onClose={() => setRoundsOpen(false)} />}
            <Bar name={league.name} />
            <div ref={markRef} className="ld-mark" />
            <div ref={pinRef} className={`ld-pin${small ? ' ld-pin--small' : ''}`}>
                <div className="ld-pin__in">
                    <section className={`ld-top${paused ? ' ld-top--paused' : ''}`} aria-label="On the clock">
                        <div className="ld-top__row">
                            <div className="ld-top__who">
                                <span className="ld-top__round">
                                    <span className="tr-kicker">{live ? `Round ${Math.floor(n / s.teams.length) + 1} of ${s.rounds}` : `${totalPicks(s)} picks`}</span>
                                </span>
                                <strong className="ld-top__turn">{turn}</strong>
                            </div>
                            {live && !(show && now.picks.length > show.spin.n) && <TurnClock endsAt={s.endsAt} pausedMs={s.pausedMs} seconds={s.seconds} mine={false} slow={s.slow} />}
                        </div>
                        {live && theme && !themeSpinning && <ThemeLine s={s} n={n} onOpen={() => setRoundsOpen(true)} />}
                        {live && (
                            <div className="ld-last">
                                <span aria-live="polite">
                                    {offline ? (
                                        'Connection lost. Trying again.'
                                    ) : themeSpinning && onClock ? (
                                        <span key={`theme-${n}`} className="ld-news">
                                            <TeamBadge color1={onClock.color1} color2={onClock.color2} size="sm" />
                                            <span className="ld-news__who">{onClock.name}</span> <span>{themeShow?.landed ? 'spun' : s.themesOwn ? 'is spinning for a theme' : 'is spinning for the theme'}</span>
                                            {themeShow?.landed ? <strong>{roundName(theme)}</strong> : themeShow && <MiniWheel />}
                                        </span>
                                    ) : spinning && onClock ? (
                                        <span key={`spin-${n}`} className="ld-news">
                                            <TeamBadge color1={onClock.color1} color2={onClock.color2} size="sm" />
                                            <span className="ld-news__who">{onClock.name}</span> <span>{!spunSchool ? 'is spinning' : spunName ? 'got' : 'spun'}</span>
                                            {spunSchool ? (
                                                <>
                                                    <SchoolLogo team={spunSchool} size={18} />
                                                    <strong>{spunName ? `${spunName.firstName} ${spunName.lastName}` : spunSchool.shortName}</strong>
                                                </>
                                            ) : (
                                                <MiniWheel />
                                            )}
                                        </span>
                                    ) : lastG && lastTeam ? (
                                        <span key={n} className="ld-news">
                                            <TeamBadge color1={lastTeam.color1} color2={lastTeam.color2} size="sm" />
                                            <span className="ld-news__who">{lastTeam.name}</span> <span>{wheel === 'gymnast' ? 'got' : 'picked'}</span>
                                            <SchoolLogo team={lastG.team} size={18} />
                                            <strong>
                                                {lastG.firstName} {lastG.lastName}
                                            </strong>
                                        </span>
                                    ) : (
                                        'The draft is on.'
                                    )}
                                </span>
                            </div>
                        )}
                        {live && (
                            <div className="ld-turns">
                                <UpNext s={s} myTeamId={NO_TEAM} autopickers={NOBODY} />
                            </div>
                        )}
                    </section>
                    {n > 0 && !small && sides.length > 1 && <SidesLine sides={sides} countScore={league.count_score} choice={choice} onOpen={() => open('teams')} />}
                    <div className="dl-tabs ld-tabs" role="tablist">
                        {(revealed ? TABS_REVEALED : TABS).map((t) => (
                            <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} className={tab === t.value ? 'on' : ''} onClick={() => open(t.value)}>
                                <DraftIcon name={t.icon} />
                                <span>{phone ? t.short : t.label}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>
            <div className="ld-panels">
                <WatchWheel items={themeItems} itemOf={themeOf} kind="themes" show={themeShow} top={!small} />
                {!themeShow && <WatchWheel items={wheelItems} itemOf={wheelItemOf} kind={show?.spin.gymnastId != null ? 'gymnasts' : 'schools'} show={show} top={!small} />}
                {/* Kept mounted so you come back to the team you were on. */}
                {revealed && (
                    <section className="ld-panel" hidden={tab !== 'who'}>
                        <h2 className="sr-only">Who’s who</h2>
                        <WhoIsWho
                            teams={s.teams.map((t) => ({ ...t, gymnasts: rosterOf(t.id) }))}
                            onOpen={setSheet}
                            toTop={() => window.scrollTo(0, listTop())}
                            last={
                                <Button onClick={() => open('board')}>See the draft board</Button>
                            }
                        />
                    </section>
                )}
                {tab === 'board' &&
                    (phone ? (
                        <>
                            {/* While picks come in, the board is only the picks. Teams has the scores. */}
                            {!live && totals && (
                                <TeamTotals teams={s.teams} totals={totals} myTeamId={null}>
                                    {totalsBar}
                                </TeamTotals>
                            )}
                            <PickLog s={s} byId={byId} myTeamId={NO_TEAM} onOpen={setSheet} />
                        </>
                    ) : (
                        <>
                            {totalsBar}
                            <Board s={s} byId={byId} myTeamId={NO_TEAM} totals={totals} onOpen={setSheet} />
                        </>
                    ))}
                {/* Kept mounted so a search isn't lost when you check another tab. */}
                <div hidden={tab !== 'pool'}>
                    <FreeAgentPicker pool={pool} poolLimit={shownLimit} inRoom drafts rostered={taken} draftedBy={draftedBy} selected={NOBODY} onToggle={setSheet} onOpen={setSheet} />
                </div>
                {tab === 'teams' && (
                    <>
                    {wide && totalsBar}
                    <div className={wide ? 'wd-teams' : undefined}>
                        {(wide || openTeam === null) && (
                            <section className="ld-panel">
                                {wide ? <h2 className="tr-h2">All teams</h2> : totalsBar}
                                <TeamList s={s} label={label} rosterOf={rosterOf} totals={totals} upCount={league.up_count} countScore={league.count_score} choice={choice} openTeam={openTeam} onTeam={setTeam} />
                            </section>
                        )}
                        {openTeam !== null && (
                            <div className="ld-panel">
                                {!wide && (
                                    <button type="button" className="ld-back wd-all" onClick={() => setTeam(null)}>
                                        ‹ All teams
                                    </button>
                                )}
                                <TeamPanel s={s} byId={byId} teamId={openTeam} upCount={league.up_count} countScore={league.count_score} choice={choice} withWhom={false} noPicker={wide} onTeam={setTeam} onOpen={setSheet} />
                            </div>
                        )}
                    </div>
                    </>
                )}
            </div>
            {sheet && (
                <GymnastSheet
                    gymnast={sheet}
                    season={season.season}
                    onClose={() => setSheet(null)}
                    actions={sheetTeam ? <span className="ld-sheetnote">Drafted by {sheetTeam}</span> : undefined}
                />
            )}
        </main>
        </AliasNamesProvider>
    );
}

const NOBODY = new Set<number>();

/** Every team: what it could score, how many picks it has, and how many gymnasts it has for each event. Best first. */
function TeamList({ s, label, rosterOf, totals, upCount, countScore, choice, openTeam, onTeam }: { s: DraftState; label: Map<number, string | null>; rosterOf: (id: number) => Gymnast[]; /** Null while stats are hidden. */ totals: Map<number, TeamTotal> | null; upCount: number; countScore: number; choice: PotentialChoice; openTeam: number | null; onTeam: (id: number) => void }) {
    const teams = totals ? [...s.teams].sort((a, b) => totals.get(b.id)!.total - totals.get(a.id)!.total) : s.teams;
    return (
        <ol className="wd-list">
            {teams.map((t) => {
                const roster = rosterOf(t.id);
                const potential = totals && teamPotential(roster, countScore, choice.scores);
                return (
                    <li key={t.id} className={t.id === openTeam ? 'on' : undefined}>
                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                        <button type="button" className="wd-list__name" aria-pressed={openTeam === null ? undefined : t.id === openTeam} title={t.name} onClick={() => onTeam(t.id)}>
                            {t.name}
                        </button>
                        {totals && <strong className="wd-list__total">{points(totals.get(t.id)!.total)}</strong>}
                        <span className="wd-list__fill">
                            <span>{[`${roster.length}/${s.rounds} picked`, label.get(t.id)].filter(Boolean).join(' · ')}</span>
                            {potential &&
                                EVENTS.map((e) => (
                                    <span key={e} title={`${EVENT_LONG[e]}: ${potential.events[e].up} of ${upCount}`}>
                                        {EVENT_SHORT[e]} <b>{`${potential.events[e].up}/${upCount}`}</b>
                                    </span>
                                ))}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}
