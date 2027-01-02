import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, GearIcon, LoadingIndicator } from 'gymcord-design-system';
import { api, League, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { LoadRun, useLoad } from '../lib/refresh';
import { isPreDraft } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';
import { formatLock, lockAt, lockDayTime } from '../lib/season';
import { NOTICE, slowDraft } from '../lib/slowDraft';
import { SAME_SCHOOL_RULE, sameSchool } from '../lib/sameSchool';
import { spinsForTrades, tradeWheelRule } from '../lib/tradeSpin';
import { missedTurn, readyOnly, WHEEL_LEAVES_OUT, WHEEL_RULE } from '../lib/wheel';
import { fetchDisplayName, fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { LeagueBadge } from '../components/LeagueBadge';
import { TeamBadge } from '../components/TeamBadge';
import { LeagueSettingsDialog } from '../components/LeagueSettingsDialog';
import { TeamSettingsDialog } from '../components/TeamSettingsDialog';
import { DeleteLeagueDialog } from '../components/DeleteLeague';
import { ManageTeamDialog } from '../components/ManageTeamDialog';
import { announceLeaguesChanged, announceLeagueUpdated } from '../lib/firstRun';
import { useInactiveTeams } from '../lib/inactiveTeams';
import { useToast } from '../components/Toast';
import { AnnounceCard, useAnnounceCardClosed } from '../components/AnnounceCard';
import { AnnounceDialog } from '../components/AnnounceDialog';
import { canAnnounce, discordChannelUrl, fetchLeagueDiscord, LeagueDiscord, needsPost, syncDiscord, useDiscordPosting } from '../lib/discord';
import '../styles/info.css';
import { withHostOverride } from '../lib/hostOverride';
import { oneOfEach } from '../lib/everyTeam';
import { aliasRule } from '../lib/aliases';
import { oneEach, poolLabel } from '../lib/draftPool';
import { LeagueNumbers } from '../components/LeagueRules';
import { SeePool } from '../components/PoolList';
import { SeeRounds } from '../components/DraftRounds';
import { themesBy, themeTrades } from '../lib/roundThemes';
import { groupLabel, leagueGroups, sideLabels } from '../lib/groups';
import { partnerSwapsOn } from '../lib/partnerSwaps';
import { hasHostTrades, noTradesLockText, tradeChoice, tradeRequestsOpen, waiverDayLabel, waiverFirst } from '../lib/trades';

const PRIORITY: Record<string, string> = {
    reverse_snake: 'Each team gets one trade per round, and the order flips every round.',
    reverse_rotating: 'Each team gets one trade per round. After each round, whoever went first moves to the back.',
    reverse_fixed: 'Each team gets one trade per round, in the same order every round.'
};

const DRAFT_ORDER: Record<string, string> = {
    snake: 'snake order',
    rotating: 'rotating order',
    fixed: 'the same order every round'
};

/** The longest a pop-up stays open for the page behind it to load again. */
const SHOW_WAIT_MS = 3000;

/** Where and how the league drafts, starting with the kind of draft. */
function howDrafted(league: League, alreadyDrafted = false): string {
    const done = Boolean(league.autodraftCompletedAt);
    const order = league.draftOrder ? `, in ${DRAFT_ORDER[league.draftOrder] ?? league.draftOrder}` : '';
    if (league.draftStyle === 'autodraft') return `Autodraft. The site ${done ? 'picked' : 'picks'} for every team from the players' draft lists${order}.`;
    const wheel = league.draftWheel;
    if (wheel && done) return `${league.slowDraft ? 'Slow' : 'Live'} wheelie draft. Teams took turns spinning a wheel ${wheel === 'school' ? 'for a school and picking someone from there' : 'for their gymnasts'}${order}.`;
    if (wheel) return `${league.slowDraft ? 'Slow' : 'Live'} wheelie draft. ${WHEEL_RULE[wheel]} ${readyOnly(league) ? `${WHEEL_LEAVES_OUT} ` : ''}Teams take turns on this site${order}. ${league.slowDraft ? `${slowDraft(wheel, league.slowSeconds)} The clock runs day and night.` : `If your time runs out, ${missedTurn(wheel)}.`}`;
    if (league.themesOwn && done) return `${league.slowDraft ? 'Slow' : 'Live'} wheelie draft. Teams took turns spinning a wheel for a theme and picking someone who fits${order}.`;
    if (league.themesOwn) return `${league.slowDraft ? 'Slow' : 'Live'} wheelie draft. Teams take turns on this site${order}. ${league.slowDraft ? `${slowDraft('school', league.slowSeconds)} The clock runs day and night.` : `If your time runs out, ${missedTurn('school')}.`}`;
    if (league.slowDraft && done) return `Slow draft. Teams took turns picking on Gymcord Fantasy over several days${order}.`;
    if (league.slowDraft) return `Slow draft on Gymcord Fantasy${order}. ${slowDraft(null, league.slowSeconds)} The clock runs day and night.`;
    if (league.draftStyle === 'live') return `Live draft. Teams ${done ? 'took' : 'take'} turns picking on this site${order}.${done ? '' : " If a team's time runs out, it gets the top gymnast left on its draft list."}`;
    if (alreadyDrafted) return 'Before the league was created. Each player adds the gymnasts they drafted.';
    return 'Outside Gymcord Fantasy, usually in a Google Sheet. Each player then adds the gymnasts they drafted.';
}

function Rule({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="li-rule">
            <dt>{label}</dt>
            <dd>{children}</dd>
        </div>
    );
}

export function LeagueInfo() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const [params, setParams] = useSearchParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const season = useSeason();
    const toast = useToast();
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [teams, setTeams] = useState<LeagueTeam[]>([]);
    const [hostName, setHostName] = useState<string | null>(null);
    const [rosterCounts, setRosterCounts] = useState<Map<number, number>>(new Map());
    const inactive = useInactiveTeams(membership);
    const [managing, setManaging] = useState<LeagueTeam | null>(null);
    const [discord, setDiscord] = useState<LeagueDiscord | null>(null);
    const discordOn = useDiscordPosting();
    const [cardClosed, closeCard] = useAnnounceCardClosed(membership?.leagueId);

    // Only the newest load counts: an older one can answer last, from before a change.
    const newest = useRef(0);
    // Null once the page is closed.
    const shownId = useRef<string | null>(null);
    useEffect(() => {
        shownId.current = membershipId ?? null;
        return () => {
            shownId.current = null;
            newest.current++;
        };
    }, [membershipId]);

    async function load(run?: LoadRun) {
        const mine = ++newest.current;
        const stale = () => run?.stale || mine !== newest.current;
        const m = await api.getMembershipById(Number(membershipId));
        if (stale()) return;
        if (!m) {
            navigate('/home');
            return;
        }
        const [t, lr, d] = await Promise.all([fetchLeagueTeams(m.leagueId), api.rosterForLeague(m.leagueId), fetchLeagueDiscord(m.leagueId)]);
        if (stale()) return;
        const counts = new Map<number, number>();
        for (const r of lr) counts.set(r.leagueMemberId, (counts.get(r.leagueMemberId) ?? 0) + 1);
        const hostTeam = t.find((x) => x.userId === m.league.commissionerId);
        const host = hostTeam ? hostTeam.ownerName : await fetchDisplayName(m.league.commissionerId).catch(() => null);
        if (stale()) return;
        setRosterCounts(counts);
        setHostName(host);
        setTeams(t);
        setDiscord(d);
        setMembership(m);
        return m;
    }

    /** After a save: shows it here and in the header together, before the pop-up closes. On a slow connection the pop-up doesn't wait. */
    async function showSaved(message: string) {
        const shown = load().then(
            (m) => (m && announceLeagueUpdated(m), true),
            () => (announceLeaguesChanged(), false)
        );
        const failed = () => toast(`${message}. Refresh the page to see it.`, 'success');
        const ok = await Promise.race([shown, new Promise<null>((done) => window.setTimeout(done, SHOW_WAIT_MS, null))]);
        if (ok === false) return failed();
        toast(message, 'success');
        if (ok === null) void shown.then((late) => late || failed());
    }

    useLoad(async (run) => {
        if (run.refresh) return void (await load(run));
        setMembership(null);
        await load(run).catch(() => toast("Couldn't load this league", 'warning'));
    }, [membershipId]);

    if (!membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const league: League = membership.league;
    const isHost = withHostOverride(membership.id, Boolean(user && league.commissionerId === user.id));
    const host = teams.find((t) => t.userId === league.commissionerId);
    const which = params.get('settings');
    // A post that's up can still be changed or taken down when announcing is switched off.
    const mayAnnounce = isHost && (discordOn || Boolean(discord?.isUp)) && !discord?.alreadyDrafted && canAnnounce(league, season.now);
    const announceOpen = mayAnnounce && which === 'announce';
    const channelUrl = discordChannelUrl(discord);
    const teamOpen = which === 'team';
    const leagueOpen = isHost && which === 'league';
    const deleteOpen = isHost && which === 'delete';
    const openSettings = (w: 'team' | 'league' | 'announce' | 'delete') => setParams({ settings: w }, { replace: true });
    const closeSettings = () => setParams({}, { replace: true });
    const week1Lock = lockAt(season.season, 1);
    const lockLocal = lockDayTime(week1Lock);
    const drafted = Boolean(league.autodraftCompletedAt);
    const groups = leagueGroups(league, teams);
    const wins = league.format === 'solo' ? ' The highest total wins the league.' : '';
    const isWaiver = league.tradeMode === 'waiver';
    const choice = tradeChoice(league);
    const injuryRequests = tradeRequestsOpen(league);

    return (
        <main className="page page--wide li">
            <header className="li-head">
                <span className="li-badge">
                    <LeagueBadge icon={league.leagueIcon} color1={host?.color1 ?? null} color2={host?.color2 ?? null} />
                </span>
                <div className="li-head__text">
                    <h1 className="li-title">{league.name}</h1>
                    <p className="li-meta">
                        <span className="dotted">
                            <span>{`${teams.length} team${teams.length === 1 ? '' : 's'}`}</span>
                            {hostName && <span>Hosted by {hostName}</span>}
                            {league.themeText && <span>{league.themeText}</span>}
                        </span>
                    </p>
                </div>
                {isHost && (
                    <Button variant="secondary" icon={<GearIcon size={18} />} onClick={() => openSettings('league')}>
                        Edit league settings
                    </Button>
                )}
            </header>

            {(channelUrl || mayAnnounce || discord?.draftLink) && (
                <div className="li-discord">
                    {mayAnnounce && (discord?.isUp ? (
                        <Button variant="secondary" onClick={() => openSettings('announce')}>
                            Edit Discord post
                        </Button>
                    ) : league.maxTeams === 1 ? null : cardClosed || !needsPost(league, discord, teams.length) ? (
                        <Button variant="secondary" onClick={() => openSettings('announce')}>
                            Preview my Discord post
                        </Button>
                    ) : (
                        <AnnounceCard title="Looking for players?" onOpen={() => openSettings('announce')} onDismiss={closeCard} onDelete={membership.alone ? () => openSettings('delete') : undefined} />
                    ))}
                    {channelUrl && (
                        <a className="gds-button gds-button--secondary" href={channelUrl} target="_blank" rel="noreferrer">
                            Open your league’s channel
                        </a>
                    )}
                    {discord?.draftLink && (
                        <a className="gds-button gds-button--secondary" href={discord.draftLink} target="_blank" rel="noreferrer">
                            Open the Google Sheet
                        </a>
                    )}
                </div>
            )}

            <LeagueNumbers league={league} />

            <div className="li-grid">
                <section className="li-card">
                    <h2>Scoring</h2>
                    <dl>
                        {league.format !== 'solo' && (
                            <Rule label="Format">
                                {league.format === 'versus'
                                    ? `Versus: ${sideLabels(league.sideNames).join(' against ')}. Each side’s score is its teams’ season totals added up, and the higher side wins.`
                                    : 'Duel: teams of two. A pair’s score is both partners’ season totals added up, and the highest pair wins.'}
                            </Rule>
                        )}
                        <Rule label="Each week">
                            Put up to {league.upCount} gymnasts on each of vault, bars, beam and floor. Your best {league.countScore} scores on
                            each event add up to your team score for the week.
                        </Rule>
                        <Rule label="No score">
                            If someone you put up doesn't compete, she scores 0. Usually that doesn't matter, because only your top{' '}
                            {league.countScore} count.
                        </Rule>
                        <Rule label="Two meets">If a gymnast competes twice in one week, her better score on each event is used.</Rule>
                        <Rule label="Standings">
                            {league.practiceAndDrop
                                ? `Weekly team scores from Week ${league.firstWeek + 1} on add up across the season, minus your lowest week.${wins}`
                                : `Weekly team scores add up across the season.${wins}`}
                        </Rule>
                        {league.practiceAndDrop && (
                            <>
                                <Rule label={`Week ${league.firstWeek}`}>Practice. Scores show, but they don’t count toward the season total.</Rule>
                                <Rule label="Lowest week">Each team’s lowest week after Week {league.firstWeek} is dropped, starting when Week {league.firstWeek + 2} ends.{league.format === 'solo' && ' A week with no lineup is a 0.'}</Rule>
                            </>
                        )}
                    </dl>
                </section>

                <section className="li-card">
                    <h2>Lineups</h2>
                    <dl>
                        <Rule label="Lock time">
                            Lineups lock every {lockLocal.day} at {lockLocal.time}. After that you can't change that week, and you can see everyone else's.
                        </Rule>
                        <Rule label="Season start">
                            Week 1 locks {formatLock(week1Lock)}. Meets before Week 1 don't count toward team scores.
                        </Rule>
                        <Rule label="Planning">You can set lineups for upcoming weeks any time before they lock.</Rule>
                        <Rule label="Still to set">In the last 2 days before the lock, the Leaderboard shows everyone in the league which teams have nobody up yet. It doesn’t show who’s in a lineup.</Rule>
                        {league.format !== 'solo' && (
                            <Rule label="Missed lineups">
                                If you leave an event empty when the week locks, the site puts up your top healthy gymnasts who have a meet. It won’t add to an event where you already picked someone. No team is removed for missing lineups.
                            </Rule>
                        )}
                        {league.format === 'solo' && league.removeInactive && league.tradeMode !== 'none' && !(drafted && teams.length === 1) && (
                            <Rule label="Missed weeks">
                                A team with no lineup 3 weeks in a row is removed, and its gymnasts go back to the draft pool. Only the league host can bring it back.
                            </Rule>
                        )}
                    </dl>
                </section>

                <section className="li-card">
                    <h2>Draft and roster</h2>
                    <dl>
                        <Rule label="Draft">{howDrafted(league, discord?.alreadyDrafted)}</Rule>
                        {drafted ? (
                            <Rule label="Drafted">
                                {formatLock(new Date(league.autodraftCompletedAt!))}. <Link to={`/leagues/${membership.id}/draft-results`}>Draft results</Link>
                            </Rule>
                        ) : (
                            league.draftStyle !== 'previously_drafted' && (
                                <Rule label="Draft time">{league.autodraftStartAt ? formatLock(new Date(league.autodraftStartAt)) : league.startWhenFull ? `${NOTICE} minutes after the last spot is taken` : 'Not set yet'}</Rule>
                            )
                        )}
                        {league.draftStyle !== 'previously_drafted' && league.randomDraftOrder && (
                            <Rule label="Team order">{drafted ? `Drawn at random when the draft ${league.draftStyle === 'live' ? 'started' : 'ran'}.` : `Drawn at random when the draft ${league.draftStyle === 'live' ? 'starts' : 'runs'}.`}</Rule>
                        )}
                        {league.hardMode && (
                            <Rule label="Hard mode">{drafted ? 'Gymnasts’ stats were hidden until the draft ended.' : 'Gymnasts’ stats are hidden from everyone until the draft ends.'}</Rule>
                        )}
                        {league.roundThemes && (
                            <Rule label={league.themesOwn ? 'Themes' : 'Theme rounds'}>
                                {drafted && !league.themesOwn && 'Every round of the draft had its own theme. '}
                                <SeeRounds themes={league.roundThemes} rule={!drafted || league.themesOwn} by={themesBy({ ...league, themesSpun: league.themesSpun && !drafted })} size={league.rosterSize} />
                                {league.tradeMode !== 'none' && ` ${themeTrades(themesBy(league))}`}
                            </Rule>
                        )}
                        {league.aliasMode && <Rule label="Aliases">{aliasRule(!isPreDraft(league), league.tradeMode !== 'none')}</Rule>}
                        <Rule label="Size">Each team has up to {league.rosterSize} gymnasts. No two teams in the league can have the same gymnast.</Rule>
                        {league.placeholders && (
                            <Rule label="Placeholders">If someone you drafted isn’t on a college roster, a placeholder takes her spot. Placeholders can’t go in lineups. Rosters are locked.</Rule>
                        )}
                        <Rule label="Draft pool">
                            {league.poolLimit
                                ? `${poolLabel(league.poolLimit)}${oneEach(league.poolLimit) ? ' on each team' : ''}. Waivers and trades follow this too.`
                                : "Any active gymnast who isn't on a team in this league is in the draft pool."}{' '}
                            <SeePool limit={league.poolLimit} />
                        </Rule>
                        {league.everyTeam && (
                            <Rule label="Every team has">
                                One of each: {oneOfEach(league.everyTeam)}. One gymnast fills one spot. Who counts as what is set when the draft starts, and anyone injured after that counts as injured. If nobody who fits is left, you can pick anyone. Waivers and trades follow this too.
                            </Rule>
                        )}
                    </dl>
                </section>

                <section className="li-card">
                    <h2>{choice === 'both' ? 'Waivers and trades' : isWaiver ? 'Waiver wire' : 'Trades'}</h2>
                    <dl>
                        {isWaiver ? (
                            <>
                                <Rule label="How it works">
                                    After Week {league.waiverStartWeek - 1} locks, you can add gymnasts from the draft pool. If your roster is full, you pick who to drop.
                                </Rule>
                                <Rule label="Start">Waivers start in Week {league.waiverStartWeek}.</Rule>
                                <Rule label="When">
                                    Waivers run every {waiverDayLabel(league.waiverProcessDay)}. Gymnasts you win count from the
                                    next week that hasn't locked.
                                </Rule>
                                {/* The wheel never gives two teams the same gymnast, so nobody has to go first. */}
                                {!spinsForTrades(league) && <Rule label="Order">
                                    {waiverFirst(league.waiverFirst).name}. {waiverFirst(league.waiverFirst).how}
                                </Rule>}
                                {!spinsForTrades(league) && <Rule label="Rounds">
                                    {PRIORITY[league.waiverPriority ?? 'reverse_fixed']}
                                </Rule>}
                            </>
                        ) : (
                            <Rule label="How it works">
                                {league.tradeMode === 'none'
                                    ? `No trades in this league. ${noTradesLockText(league.draftStyle, league.placeholders)} and stay that way all season. Only the league host can move a gymnast, to fix a mistake.`
                                    : league.lateRosterAdds && !league.placeholders && !spinsForTrades(league) && !league.aliasMode
                                    ? 'After Week 1 locks, a team with an open roster spot can still add a gymnast from the draft pool.'
                                    : "Rosters stay the same after the draft, unless the league host approves a swap."}
                            </Rule>
                        )}
                        {spinsForTrades(league) && <Rule label="Wheel">{tradeWheelRule(isWaiver)}</Rule>}
                        {sameSchool(league) && <Rule label="Same school">{SAME_SCHOOL_RULE} An open spot goes by the school of whoever left it.</Rule>}
                        {injuryRequests && (
                            <Rule label={hasHostTrades(choice) ? 'Swaps' : 'Injuries'}>
                                You can ask the league host to swap a gymnast for someone from the draft pool
                                {hasHostTrades(choice) ? ' for any reason once Week 1 locks' : league.seasonEndingOnly ? ' if she has a season-ending injury or leaves her school’s roster' : ' for an injury or roster removal'}.
                                The host approves each one.
                                {league.draftStyle !== 'previously_drafted' && ' For an injured gymnast, you can ask as soon as the draft is done.'}
                                {choice === 'both' && ' An approved swap happens right away, before any waiver wire trade for the same gymnast.'}
                            </Rule>
                        )}
                        {partnerSwapsOn(league) && (
                            <Rule label="Partner swaps">
                                After Week 1 locks, partners can swap one gymnast for another, once a week. They both have to say yes, and the league host doesn’t have to approve it. A gymnast who just joined either team can be swapped after the next lock.
                            </Rule>
                        )}
                        {league.otherTradeRules && <Rule label="House rules">{league.otherTradeRules}</Rule>}
                    </dl>
                </section>
            </div>

            <section className="li-card li-teams">
                <h2>Teams</h2>
                <ul>
                    {teams.map((t) => (
                        <li key={t.memberId}>
                            <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                            <span className="li-teams__text">
                                <span className="li-teams__name">{t.teamName}</span>
                                <span className="li-teams__owner">
                                    <span className="dotted">
                                        <span>{t.ownerName}</span>
                                        {groupLabel(groups, teams, t.memberId) && <span>{groupLabel(groups, teams, t.memberId)}</span>}
                                    </span>
                                    {t.userId === league.commissionerId && <span className="li-host">League host</span>}
                                    {inactive.of(t.memberId)?.removed && <span className="li-host">Removed</span>}
                                </span>
                            </span>
                            {isHost && t.userId !== league.commissionerId && (
                                <button type="button" className="li-manage" aria-label={`Manage ${t.teamName}`} onClick={() => setManaging(t)}>
                                    Manage
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
                {isHost && league.joinCode && <p className="li-fine">Invite code: <strong>{league.joinCode}</strong></p>}
            </section>

            {teamOpen && membership.isPlaying && (
                <TeamSettingsDialog
                    membership={membership}
                    isHost={false}
                    onClose={closeSettings}
                    onOpenLeagueSettings={() => openSettings('league')}
                    onSaved={(m) => {
                        closeSettings();
                        newest.current++;
                        setMembership(m);
                        setTeams((was) => was.map((t) => (t.memberId === m.id ? { ...t, teamName: m.teamName, color1: m.teamColor1, color2: m.teamColor2 } : t)));
                        announceLeagueUpdated(m);
                        toast('Team saved', 'success');
                    }}
                />
            )}
            {announceOpen && (
                <AnnounceDialog
                    league={league}
                    teamCount={teams.length}
                    hostName={hostName ?? ''}
                    discord={discord}
                    onClose={closeSettings}
                    onDone={async (message) => {
                        closeSettings();
                        if (message) {
                            const postUrl = (await fetchLeagueDiscord(league.id))?.postUrl;
                            toast(message, 'success', postUrl ? { href: postUrl, label: 'See it' } : undefined);
                        }
                        load().catch(() => {});
                    }}
                />
            )}
            {isHost && managing && (
                <ManageTeamDialog
                    key={managing.memberId}
                    league={league}
                    team={managing}
                    gymnasts={rosterCounts.get(managing.memberId) ?? 0}
                    removed={inactive.of(managing.memberId)?.removed ?? null}
                    hostIsPlaying={membership.isPlaying}
                    membershipId={membership.id}
                    onClose={() => setManaging(null)}
                    onDone={async (message, leftLeague) => {
                        if (leftLeague) {
                            toast(message, 'success');
                            return navigate('/home');
                        }
                        inactive.reload();
                        await showSaved(message);
                        setManaging(null);
                    }}
                />
            )}
            {deleteOpen && (
                <DeleteLeagueDialog
                    league={league}
                    teamCount={teams.length}
                    alone={membership.alone}
                    onClose={closeSettings}
                    onDeleted={() => {
                        toast(`${league.name} was deleted`, 'success');
                        navigate('/home');
                    }}
                />
            )}
            {leagueOpen && (
                <LeagueSettingsDialog
                    league={league}
                    teams={teams}
                    rosterCounts={rosterCounts}
                    onClose={closeSettings}
                    onDelete={() => openSettings('delete')}
                    // In place of this page, whose address has the open pop-up in it. Back would open it again.
                    onAliases={() => navigate(`/leagues/${membership.id}/aliases`, { replace: true })}
                    onSaveFailed={() => load().then((m) => m && announceLeagueUpdated(m), () => {})}
                    onSaved={async () => {
                        syncDiscord(league.id);
                        await showSaved('League settings saved');
                        // Not if they've gone to another page meanwhile.
                        if (shownId.current === membershipId) closeSettings();
                    }}
                />
            )}
        </main>
    );
}
