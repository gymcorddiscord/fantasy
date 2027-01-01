import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Dropdown, LoadingIndicator, SegmentedToggle } from 'gymcord-design-system';
import { oneOf, useKept } from '../lib/kept';
import { api, Gymnast, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useLoad } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { formatLock } from '../lib/season';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { aliasNames, AliasNamesProvider, fetchAliasPool } from '../lib/aliases';
import { siteChoice } from '../lib/draftPool';
import { DraftResultPick, DraftResults as Results, draftTable, explainPicks, fetchDraftListIds, fetchDraftResults } from '../lib/draftResults';
import { DraftBoard, TeamTotals, TotalsBar } from '../components/DraftBoard';
import { usePotentialChoice } from '../components/ScoringPotential';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { teamTotals } from '../lib/potential';
import { GymnastSheet } from '../components/GymnastSheet';
import { TeamBadge } from '../components/TeamBadge';
import { GymnastLine } from './Trades';

const ORDER_TEXT: Record<string, string> = {
    snake: 'Teams took turns, and the order flipped every round.',
    rotating: 'Teams took turns. After each round, whoever went first moved to the back.',
    fixed: 'Teams took turns in the same order every round.'
};

interface Data {
    membership: LeagueMembership;
    teams: LeagueTeam[];
    results: Results | null;
    /** Null when this isn't the viewer's own team, or the host isn't playing. */
    myList: number[] | null;
    /** In a league with aliases: what each gymnast was called in the draft. */
    names: Map<number, string>;
}

/** Every pick of an autodraft or live draft in order. For an autodraft, also why the viewer got each of theirs. Opened from the More menu. */
export function DraftResults() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const season = useSeason();
    const [data, setData] = useState<Data | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [team, setTeam] = useKept('team', 'all');
    const teamsOf = useRef(membershipId);
    const [view, setView] = useKept<'board' | 'list'>('view', 'board', oneOf('board', 'list'));
    const phone = useMediaQuery(MOBILE_QUERY);
    const board = useMemo(() => draftTable(data?.results?.picks ?? [], data?.teams ?? []), [data]);
    const drafted = useMemo(() => (data?.results?.picks ?? []).map((p) => p.gymnast), [data]);
    const choice = usePotentialChoice(data?.membership.league.poolLimit ?? null, drafted);
    const [sheet, setSheet] = useState<Gymnast | null>(null);

    useLoad(async (run) => {
        if (!run.refresh) {
            setData(null);
            setFailed(false);
            // Another league has other teams.
            if (teamsOf.current !== membershipId) setTeam('all');
            teamsOf.current = membershipId;
        }
        try {
            const membership = await api.getMembershipById(Number(membershipId));
            if (run.stale) return;
            if (!membership) {
                navigate('/home');
                return;
            }
            const { aliasMode } = membership.league;
            const [teams, results, pool] = await Promise.all([fetchLeagueTeams(membership.leagueId), fetchDraftResults(membership.leagueId), aliasMode ? fetchAliasPool(membership.leagueId) : null]);
            const mine = teams.some((t) => t.memberId === membership.id && t.userId === user?.id);
            const myList = mine ? await fetchDraftListIds(membership.id) : null;
            if (run.stale) return;
            setData({ membership, teams, results, myList, names: aliasNames(pool) });
            setFailed(false);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setFailed(true);
        }
    }, [membershipId, user?.id, attempt]);

    const why = useMemo(
        () => (data?.results && data.myList && data.membership.league.draftStyle !== 'live' && !data.membership.league.aliasMode ? explainPicks(data.results.picks, data.membership.id, data.myList, data.membership.league.poolLimit, data.membership.league.hardMode) : new Map<number, string>()),
        [data]
    );
    const rounds = useMemo(() => {
        const out = new Map<number, DraftResultPick[]>();
        for (const p of data?.results?.picks ?? []) {
            if (team !== 'all' && String(p.memberId) !== team) continue;
            out.set(p.round, [...(out.get(p.round) ?? []), p]);
        }
        return Array.from(out);
    }, [data, team]);

    if (failed) {
        return (
            <main className="page page--wide dr" data-load-failed>
                <h1 className="tr-title">Draft results</h1>
                <p className="tr-error">Couldn't load the draft results. Check your connection and try again.</p>
                <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                    Try again
                </Button>
            </main>
        );
    }
    if (!data) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const { membership, teams, results, myList } = data;
    const byId = new Map(teams.map((t) => [t.memberId, t]));
    const live = membership.league.draftStyle === 'live';
    if (!results || results.picks.length === 0) {
        return (
            <main className="page page--wide dr">
                <h1 className="tr-title">Draft results</h1>
                <p className="tr-meta">
                    {membership.league.autodraftCompletedAt
                        ? 'The draft made no picks.'
                        : membership.league.draftStyle === 'autodraft'
                          ? "The autodraft hasn't run yet. Every pick shows here once it does."
                          : live
                            ? `The ${membership.league.slowDraft ? 'slow' : 'live'} draft hasn't happened yet. Every pick shows here once it's done.`
                            : "This league didn't draft on this site, so there are no picks to show."}
                </p>
            </main>
        );
    }

    const options = [
        { value: 'all', label: 'All teams' },
        ...teams
            .slice()
            .sort((a, b) => Number(b.memberId === membership.id) - Number(a.memberId === membership.id))
            .map((t) => ({ value: String(t.memberId), label: t.memberId === membership.id && myList ? `${t.teamName} (you)` : t.teamName }))
    ];

    const countScore = membership.league.countScore;
    const mineId = myList ? membership.id : null;
    const totals = teamTotals(board.teams.map((t) => t.id), board.roster, countScore, choice.scores, true);
    const cell = (round: number, teamId: number) => {
        const p = board.pick(round, teamId);
        return p && { n: p.overall, gymnast: p.gymnast };
    };
    const bar = <TotalsBar choice={choice} countScore={countScore} />;
    const rule = (
            <p className="dr-rule">
                {ORDER_TEXT[membership.league.draftOrder ?? 'fixed']}
                {membership.league.aliasMode && ' They picked aliases, and found out who each one was at the end.'}
                {!live &&
                    ` Each team got the highest ${membership.league.aliasMode ? 'alias' : 'gymnast'} on its draft list ${membership.league.aliasMode ? 'that' : 'who'} wasn't taken yet. A team with no one left on its list got ${siteChoice(membership.league.poolLimit, membership.league.aliasMode ? 'aliases' : membership.league.hardMode, true)}.`}
            </p>
    );
    const asBoard = !phone && view === 'board';

    return (
        <AliasNamesProvider value={data.names}>
        <main className="page page--wide dr">
            <header className="dr-head">
                <div>
                    <h1 className="tr-title">Draft results</h1>
                    <p className="tr-meta">{membership.league.slowDraft ? 'Slow draft, started' : live ? 'Live draft,' : 'Autodrafted'} {formatLock(new Date(results.draftedAt))}</p>
                </div>
                <div className="dr-tools">
                    {!asBoard && !phone && (
                        <div className="dr-team">
                            <Dropdown options={options} value={team} onChange={(v) => setTeam(String(v))} />
                        </div>
                    )}
                    {!phone && <SegmentedToggle size="sm" value={view} onChange={setView} options={[{ value: 'board', label: 'Board' }, { value: 'list', label: 'List' }]} />}
                </div>
            </header>
            {!asBoard && !phone && rule}
            {asBoard && (
                <div>
                    {bar}
                    <DraftBoard teams={board.teams} rounds={board.rounds} cell={cell} totals={totals} myTeamId={mineId} onOpen={setSheet} />
                    <div className="dr-rule--after">{rule}</div>
                </div>
            )}
            {phone && (
                <>
                    <TeamTotals teams={board.teams} totals={totals} myTeamId={mineId}>{bar}</TeamTotals>
                    {rule}
                    <div className="dr-team">
                        <Dropdown options={options} value={team} onChange={(v) => setTeam(String(v))} />
                    </div>
                </>
            )}
            {!asBoard && rounds.length === 0 && <p className="tr-muted">This team didn't get any gymnasts in the draft.</p>}
            {!asBoard && rounds.map(([round, picks]) => (
                <section key={round} aria-labelledby={`dr-round-${round}`}>
                    <h2 id={`dr-round-${round}`} className="tr-h2 dr-round">
                        Round {round}
                    </h2>
                    <ol className="dr-picks">
                        {picks.map((p) => {
                            const t = p.memberId != null ? byId.get(p.memberId) : undefined;
                            const mine = Boolean(myList) && p.memberId === membership.id;
                            return (
                                <li key={p.overall} className={mine ? 'dr-pick dr-pick--you' : 'dr-pick'}>
                                    <span className="ls-order__n" aria-label={`Pick ${p.overall}`}>
                                        {p.overall}
                                    </span>
                                    <div className="dr-pick__who">
                                        <GymnastLine g={p.gymnast} onOpen={setSheet} />
                                        {why.has(p.gymnast.id) && mine && <p className="dr-why">{why.get(p.gymnast.id)}</p>}
                                    </div>
                                    <span className="dr-pick__team">
                                        <TeamBadge color1={t?.color1 ?? null} color2={t?.color2 ?? null} size="sm" />
                                        <span className="dr-pick__name">{t?.teamName ?? p.teamName}</span>
                                        {mine && <span className="tr-you">You</span>}
                                    </span>
                                </li>
                            );
                        })}
                    </ol>
                </section>
            ))}
            <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />
        </main>
        </AliasNamesProvider>
    );
}
