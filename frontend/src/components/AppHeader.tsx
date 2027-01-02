import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
    AnalyticsIcon,
    AppHeader as DSAppHeader,
    Logo,
    LoadingIndicator,
    LoggedOutHeader,
    LeagueSwitcher,
    PlusIcon,
    DotsSixIcon,
    type AppHeaderTab,
    type LeagueOption,
    type WeekOption
} from 'gymcord-design-system';
import { createPortal } from 'react-dom';
import { Dialog } from './Dialog';
import { useRefresh } from '../lib/refresh';
import { useAuth } from '../lib/AuthContext';
import { applyTheme, getInitialTheme, Theme } from '../lib/theme';
import { api, LeagueMembership } from '../lib/api';
import { useSeason } from '../lib/SeasonContext';
import { weekRangeShort, weekStatus } from '../lib/season';
import { useModals } from '../lib/ModalsContext';
import { DraftWhen } from './DraftWhen';
import { HostBadge } from './HostBadge';
import { LeagueBadge } from './LeagueBadge';
import { AccountMenu, LeagueAccountMenu } from './AccountMenu';
import { WeekArrows } from './WeekArrows';
import { LeagueNavExtras } from './LeagueNavExtras';
import { LeagueOrder } from './LeagueOrder';
import { LEAGUE_SHEET_QUERY, LeagueSheet } from './LeagueSheet';
import { useToast } from './Toast';
import { copyText, inviteLink, leagueLinkName } from '../lib/clipboard';
import { announceLeaguesChanged, LEAGUES_CHANGED, type LeaguesChange } from '../lib/firstRun';
import { knowLeagues } from '../lib/hostNews';
import { withHostOverride } from '../lib/hostOverride';
import { isDrafting, isMyTurn, type DraftNow } from '../lib/draftNow';
import { askDrafts, couldBeOn } from '../lib/draftsOn';
import { DRAFTED, DRAFTING, EMPTY, groupLeagues, hasSeveralTeams, isHostOf, isPreDraft, justDrafted, MY_TURN, UNDRAFTED } from '../lib/predraft';
import { rememberPage } from '../lib/lastPage';
import { useMediaQuery } from '../lib/useMediaQuery';
import { lazyPage, PageErrorBoundary } from '../lib/lazyPage';
import type { ShareRosterProps } from './ShareRosterDialog';

const ShareRosterDialog = lazyPage<'ShareRosterDialog', ShareRosterProps>(() => import('./ShareRosterDialog'), 'ShareRosterDialog');
const SpecLinkDialog = lazyPage<'SpecLinkDialog', { leagueId: number; name: string; onClose: () => void }>(() => import('./SpecLink'), 'SpecLinkDialog');

/** The Draft tab only matters until rosters are set: once Week 1 locks, or the league has drafted on the site. */
function draftIsOver(m: LeagueMembership | undefined, preseason: boolean): boolean {
    if (!m) return false;
    if (!preseason) return true;
    return m.league.draftStyle !== 'previously_drafted' && Boolean(m.league.autodraftCompletedAt);
}

export function AppHeader() {
    const { user, logout } = useAuth();
    const { openCreateLeague } = useModals();
    const toast = useToast();
    const navigate = useNavigate();
    const location = useLocation();
    const [theme, setTheme] = useState<Theme>(getInitialTheme());
    const [myLeagues, setMyLeagues] = useState<LeagueMembership[]>([]);
    const season = useSeason();
    const phone = useMediaQuery(LEAGUE_SHEET_QUERY);
    const [leaguesOpen, setLeaguesOpen] = useState(false);
    /** The page Share team stats was opened on, so going to another page closes it. */
    const [sharingOn, setSharingOn] = useState<string | null>(null);
    /** The same for the spec link. */
    const [specOn, setSpecOn] = useState<string | null>(null);
    // Edit order is open. On phones it covers the league list, which comes back afterwards.
    const [ordering, setOrdering] = useState<{ needsYou: boolean } | null>(null);
    // Leagues just joined or created. They say "New" the first time the league list opens.
    const [newLeagues, setNewLeagues] = useState<{ id: string; seen: boolean }[]>([]);
    // Which drafts are happening now, by league. Asked again each time the league list opens.
    const [drafts, setDrafts] = useState<Map<number, DraftNow>>(new Map());
    const [menuWaits, setMenuWaits] = useState(false);
    const asking = useRef(0);
    const checkDrafts = async () => {
        const found = await askDrafts(myLeagues, season.now);
        setDrafts(found);
        return found;
    };
    const listed = useRef(myLeagues);
    listed.current = myLeagues;
    useEffect(() => knowLeagues(myLeagues), [myLeagues]);
    // Only the newest request for the list counts: an older one can answer last, from before a change.
    const newest = useRef(0);

    // Every week in the season for the header's week switcher, labeled by
    // where it stands right now: OPEN (picks editable), LIVE (locked, meets
    // under way), FINAL, or UPCOMING (opens after the current week locks —
    // you can still plan ahead there).
    const weekOptions: WeekOption[] = useMemo(
        () =>
            Array.from({ length: season.lastWeek }, (_, i) => {
                const value = i + 1;
                const st = weekStatus(season.season, value, season.now);
                const statusLabel =
                    st === 'final' ? 'FINAL' : st === 'live' ? 'LOCKED' : value === season.week ? 'OPEN' : 'UPCOMING';
                // The DS types label as a string but renders it as-is, so a node
                // lets the date range sit beside the week name in smaller text.
                const label = (
                    <>
                        Week {value}
                        <span className="week-range">{weekRangeShort(season.season, value)}</span>
                    </>
                ) as unknown as string;
                return { value, label, statusLabel };
            }),
        [season.lastWeek, season.season, season.week, season.now]
    );

    useEffect(() => { applyTheme(theme); }, [theme]);

    // Kept across pages. Fetched again after a league is created, joined or changed, and
    // when someone comes back to the tab, in case they did that on another device.
    useEffect(() => {
        if (!user) {
            setMyLeagues([]);
            return;
        }
        let retry = 0;
        const load = async (attempt = 0) => {
            window.clearTimeout(retry);
            const mine = ++newest.current;
            try {
                const leagues = await api.myLeagues();
                if (mine === newest.current) setMyLeagues((was) => (JSON.stringify(was) === JSON.stringify(leagues) ? was : leagues));
            } catch {
                if (mine === newest.current && attempt < 3) retry = window.setTimeout(() => load(attempt + 1), 2000 * 2 ** attempt);
            }
        };
        const onChanged = (e: Event) => {
            const { joined, updated, leftLeagueId } = (e as CustomEvent<LeaguesChange>).detail;
            if (joined && !listed.current.some((m) => m.id === joined.id)) setNewLeagues((was) => [...was.filter((n) => n.id !== String(joined.id)), { id: String(joined.id), seen: false }]);
            const fresh = joined ?? updated;
            if (fresh) setMyLeagues((was) => (was.some((m) => m.id === fresh.id) ? was.map((m) => (m.id === fresh.id ? fresh : m)) : joined ? [joined, ...was] : was));
            if (leftLeagueId !== undefined) {
                setMyLeagues((was) => was.filter((m) => m.leagueId !== leftLeagueId));
                // Home must not send them back to it.
                const last = `gymcord-last-league:${user.id}`;
                if (listed.current.some((m) => m.leagueId === leftLeagueId && String(m.id) === localStorage.getItem(last))) localStorage.removeItem(last);
            }
            load();
        };
        const onVisible = () => {
            if (document.visibilityState === 'visible') load();
        };
        load();
        window.addEventListener(LEAGUES_CHANGED, onChanged);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            newest.current++;
            window.clearTimeout(retry);
            window.removeEventListener(LEAGUES_CHANGED, onChanged);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [user?.id]);

    useRefresh(async () => {
        if (!user) return;
        const mine = ++newest.current;
        const leagues = await api.myLeagues();
        if (mine === newest.current) setMyLeagues(leagues);
    });

    // After the draft, a league's front door is Lineups rather than the Draft tab.
    useEffect(() => {
        const m = location.pathname.match(/^\/leagues\/(\d+)\/?$/);
        if (!m) return;
        const mem = myLeagues.find((x) => String(x.id) === m[1]);
        if (draftIsOver(mem, season.phase === 'preseason')) navigate(`/leagues/${m[1]}/lineups`, { replace: true });
    }, [location.pathname, myLeagues, season.phase, navigate]);

    // Real leagues, plus synthetic entries so "Create a league" and "Edit order" stay
    // reachable from the same top-corner switcher now that Home isn't the default landing
    // page anymore. Joining isn't here: players open the link their host gives them.
    // The switcher has no other extension point.
    const leagueOptions: LeagueOption[] = useMemo(
        () => [
            ...myLeagues.map((m) => ({
                id: String(m.id),
                teamName: m.teamName,
                leagueName: m.league.name,
                icon: <LeagueBadge icon={m.league.leagueIcon} color1={m.teamColor1} color2={m.teamColor2} size="sm" />
            })),
            ...(hasSeveralTeams(myLeagues) ? [{ id: '__all__', teamName: 'All teams', leagueName: 'Stats across every league', icon: <span data-all-teams=""><AnalyticsIcon size={18} /></span> }] : []),
            { id: '__create__', teamName: 'Create a league', leagueName: 'Host your own', icon: <PlusIcon size={16} /> },
            ...(myLeagues.length > 1 ? [{ id: '__order__', teamName: 'Edit order', leagueName: 'Put your leagues in any order', icon: <DotsSixIcon size={18} /> }] : [])
        ],
        [myLeagues]
    );
    // Drafts where it's your turn come first, then the others happening now, then leagues with nobody but you, then the ones that haven't drafted, each under its own heading.
    const { turn, live, empty, undrafted, drafted } = groupLeagues(myLeagues, season.now, (m) => isDrafting(m, season.now, drafts), (m) => isMyTurn(m, season.now, drafts));
    const grouped = [turn, live, empty, undrafted, drafted].filter((g) => g.length > 0).length > 1;
    const headings = new Map<string, string>();
    if (turn.length > 0) headings.set(String(turn[0].id), MY_TURN);
    if (live.length > 0) headings.set(String(live[0].id), DRAFTING);
    if (empty.length > 0) headings.set(String(empty[0].id), EMPTY);
    if (undrafted.length > 0) headings.set(String(undrafted[0].id), UNDRAFTED);
    if (grouped && drafted.length > 0) headings.set(String(drafted[0].id), DRAFTED);
    const inMenu = grouped
        ? [...[...turn, ...live, ...empty, ...undrafted, ...drafted].map((m) => leagueOptions.find((l) => l.id === String(m.id))!), ...leagueOptions.filter((l) => l.id.startsWith('__'))]
        : leagueOptions;
    const hosted = new Set(myLeagues.filter(isHostOf).map((m) => String(m.id)));
    // The design system types both names as strings but renders them as-is, so a node lets "New", the draft's
    // date, the group's heading and the host's shield sit with them. Only for its menu: the league sheet and Edit order need the plain name.
    const menuLeagues = inMenu.map((option) => {
        const l = hosted.has(option.id) ? { ...option, leagueName: (<>{option.leagueName}<HostBadge /></>) as unknown as string } : option;
        if (grouped && l.id === '__order__') return { ...l, leagueName: 'Change the order in each group' };
        const heading = headings.get(l.id);
        const isNew = newLeagues.some((n) => n.id === l.id);
        const drafting = [...live, ...empty, ...undrafted].find((m) => String(m.id) === l.id && isPreDraft(m.league))?.league;
        if (!heading && !isNew && !drafting) return l;
        return { ...l, teamName: (<>{heading && <span className={`league-group${heading === MY_TURN ? ' league-group--turn' : ''}`} data-title={heading} />}{l.teamName}{isNew && <span className="league-new">New</span>}{drafting && <DraftWhen league={drafting} live={live.some((m) => m.leagueId === drafting.id)} now={drafts.get(drafting.id)} />}</>) as unknown as string };
    });

    function handleLeagueChange(id: string) {
        if (id === '__create__') openCreateLeague();
        else if (id === '__all__') navigate('/all-teams');
        else if (id === '__order__') setOrdering({ needsYou: false });
        else navigate(`/leagues/${id}`);
    }

    // On phones the switcher opens a full screen list instead of the design system's menu. The menu
    // opens itself, so take the tap before it gets there.
    function openLeagueSheet(e: MouseEvent) {
        const button = (e.target as Element).closest('.gds-league-switcher');
        if (!button) return;
        if (button.getAttribute('aria-expanded') !== 'true') setNewLeagues((was) => was.filter((n) => !n.seen).map((n) => ({ ...n, seen: true })));
        if (!phone) {
            // The menu opens itself. Keep it unseen until the answers are in, for half a second at most, so rows don't move under the mouse.
            if (button.getAttribute('aria-expanded') !== 'true' && couldBeOn(myLeagues, season.now).length > 0) {
                const wait = ++asking.current;
                const show = () => wait === asking.current && setMenuWaits(false);
                setMenuWaits(true);
                window.setTimeout(show, 500);
                void checkDrafts().finally(show);
            }
            return;
        }
        e.stopPropagation();
        setLeaguesOpen(true);
    }

    async function saveOrder(ids: string[]) {
        await api.setLeagueOrder(ids.map(Number));
        // Leagues that aren't on the saved list, such as one joined meanwhile, go on top.
        const at = (m: LeagueMembership) => ids.indexOf(String(m.id));
        setMyLeagues((was) => [...was].sort((a, b) => at(a) - at(b)));
        announceLeaguesChanged();
        toast(ordering?.needsYou ? 'Order saved. Leagues that need you still come first.' : turn.length + live.length > 0 ? 'Order saved. Drafts in progress still come first.' : grouped ? empty.length > 0 ? 'Order saved. Leagues that need players still come first.' : 'Order saved. Leagues that haven\u2019t drafted still come first.' : 'Order saved', 'success');
        setOrdering(null);
    }

    function leagueSheet(activeLeagueId: string | null) {
        if (ordering) {
            return (
                <LeagueOrder
                    leagues={leagueOptions.filter((l) => !l.id.startsWith('__'))}
                    fullScreen={phone}
                    onSave={saveOrder}
                    onClose={() => setOrdering(null)}
                />
            );
        }
        if (!phone || !leaguesOpen) return null;
        const close = (then?: () => void) => () => {
            setLeaguesOpen(false);
            then?.();
        };
        return (
            <LeagueSheet
                leagues={leagueOptions.filter((l) => !l.id.startsWith('__'))}
                memberships={myLeagues}
                activeLeagueId={activeLeagueId}
                newLeagueIds={newLeagues.map((n) => n.id)}
                askDrafts={checkDrafts}
                drafts={drafts}
                onPick={(id, path) => close(() => (path ? navigate(path) : id !== activeLeagueId && handleLeagueChange(id)))()}
                onCreate={close(() => handleLeagueChange('__create__'))}
                onAllTeams={hasSeveralTeams(myLeagues) ? close(() => handleLeagueChange('__all__')) : undefined}
                onClose={close()}
                onEditOrder={myLeagues.length > 1 ? (needsYou) => setOrdering({ needsYou }) : undefined}
            />
        );
    }

    async function onLogout() {
        await logout();
        navigate('/');
    }

    // Remember the last league opened, so /home can send people back to it.
    const lastLeagueId = location.pathname.match(/^\/leagues\/(\d+)/)?.[1];
    useEffect(() => {
        if (lastLeagueId && user) localStorage.setItem(`gymcord-last-league:${user.id}`, lastLeagueId);
    }, [lastLeagueId, user?.id]);

    useEffect(() => rememberPage(location.pathname + location.search), [location.pathname, location.search]);

    // The design system marks the league pages in the nav bar as tabs. They're places to go,
    // so tell screen readers which page is open instead. Runs after every render on purpose.
    useLayoutEffect(() => {
        document.querySelectorAll('.gds-m3-navbar__row > .gds-m3-tab').forEach((tab) => {
            tab.removeAttribute('role');
            tab.removeAttribute('aria-selected');
            if (tab.classList.contains('gds-m3-tab--active') && !tab.classList.contains('nav-gear')) tab.setAttribute('aria-current', 'page');
            else tab.removeAttribute('aria-current');
        });
    });

    if (!user) {
        return (
            <LoggedOutHeader
                logoHref="#/home"
                theme={theme}
                onThemeToggle={setTheme}
                onLogIn={() => navigate('/')}
                onSignUp={() => navigate('/')}
            />
        );
    }


    const account = {
        user,
        theme,
        onThemeChange: setTheme,
        onAdmin: user.role === 'admin' ? () => navigate('/admin') : undefined,
        onScores: user.role === 'scorer' ? () => navigate('/scores') : undefined,
        onLogOut: onLogout
    };

    // Shared by every league page so the 5-tab nav routes the same way no
    // matter which of those pages is showing it.
    function onSeasonTabChange(membershipId: string, viewedWeek: number) {
        return (tab: AppHeaderTab) => {
            if (tab === 'draft') navigate(`/leagues/${membershipId}`);
            else if (tab === 'lineups') navigate(`/leagues/${membershipId}/lineups/${viewedWeek}`);
            else if (tab === 'leaderboard') navigate(`/leagues/${membershipId}/leaderboard?week=${viewedWeek}`);
            else if (tab === 'trades') navigate(`/leagues/${membershipId}/trades`);
            else if (tab === 'analytics') navigate(`/leagues/${membershipId}/analytics`);
        };
    }


    // Every league page (View League = the Draft tab, Lineups, Leaderboard,
    // Trades, Analytics) shares one season header. The week switcher moves
    // the Leaderboard between weeks in place; everywhere else it opens that
    // week's Lineups.
    const leagueMatch = location.pathname.match(/^\/leagues\/(\d+)(?:\/(lineups|leaderboard|trades|analytics|info|draft-results|aliases|reveal)(?:\/(\d+))?)?\/?$/);
    if (leagueMatch) {
        const membershipId = leagueMatch[1];
        const section = leagueMatch[2] ?? 'draft';
        const params = new URLSearchParams(location.search);
        const routeWeek = leagueMatch[3] ? Number(leagueMatch[3]) : section === 'leaderboard' && params.get('week') ? Number(params.get('week')) : NaN;
        // The leaderboard defaults to the newest locked week (standings only exist once a week locks).
        const latestLocked = season.phase === 'preseason' ? 1 : season.phase === 'postseason' ? season.lastWeek : Math.max(1, season.week - 1);
        const fallbackWeek = section === 'leaderboard' ? latestLocked : season.week;
        let viewedWeek = Number.isFinite(routeWeek) && routeWeek >= 1 ? routeWeek : fallbackWeek;
        if (section === 'leaderboard') viewedWeek = Math.min(viewedWeek, latestLocked);
        // 'gymnasts' isn't one of the season tabs, so no DS tab lights up on Info or Draft results.
        const thisMembership = myLeagues.find((m) => String(m.id) === membershipId);
        /** Just names and schools, in the order the player keeps them in. */
        const downloadRoster = async (team: LeagueMembership) => {
            try {
                const [roster, { saveSpreadsheet }] = await Promise.all([api.rosterForMember(team.id), import('../lib/spreadsheet')]);
                if (roster.length === 0) return toast('Your roster is empty', 'info');
                const saved = await saveSpreadsheet([team.teamName, 'roster'], [['Name', 'School'], ...roster.map(({ gymnast: g }) => [`${g.firstName} ${g.lastName}`, g.team.shortName])]);
                if (saved) toast(saved, 'success');
            } catch {
                toast("Your roster didn't download. Check your connection and try again.", 'warning');
            }
        };
        // The host opens Aliases from the Draft tab, and after the draft from Trades.
        const under = section === 'aliases' ? (isPreDraft(thisMembership?.league) ? 'draft' : 'trades') : section;
        const activeTab = (['info', 'draft-results', 'reveal'].includes(under) ? 'gymnasts' : under) as AppHeaderTab;
        const isHost = withHostOverride(membershipId, Boolean(thisMembership && thisMembership.league.commissionerId === user.id));
        const inviteCode = thisMembership?.league.joinCode;
        const goWeek = (week: number) =>
            section === 'leaderboard'
                ? navigate(`/leagues/${membershipId}/leaderboard?week=${week}`)
                : navigate(`/leagues/${membershipId}/lineups/${week}`);
        const hideDraft = draftIsOver(thisMembership, season.phase === 'preseason');
        // Until the draft happens there are no lineups to set, so the week pill just says Preseason.
        const predraft = isPreDraft(thisMembership?.league);
        const weekOpen = weekOptions.find((w) => w.value === viewedWeek)?.statusLabel === 'OPEN';
        return (
            <div className={`app-header--authed${hideDraft ? ' app-header--no-draft' : ''}${predraft ? ' app-header--predraft' : ''}${weekOpen ? ' app-header--week-open' : ''}${menuWaits ? ' app-header--menu-waits' : ''}`} onClickCapture={openLeagueSheet}>
                {leagueSheet(membershipId)}
                <LeagueNavExtras
                    key={location.pathname}
                    active={section === 'info' || section === 'draft-results'}
                    isHost={isHost}
                    full={thisMembership?.full ?? false}
                    justDrafted={Boolean(thisMembership && justDrafted(thisMembership.league, season.now))}
                    undrafted={predraft ? thisMembership : undefined}
                    onInfo={() => navigate(`/leagues/${membershipId}/info`)}
                    onDraftResults={
                        thisMembership?.league.autodraftCompletedAt
                            ? () => navigate(`/leagues/${membershipId}/draft-results`)
                            : undefined
                    }
                    onLeagueSettings={() => navigate(`/leagues/${membershipId}/info?settings=league`)}
                    onTeamSettings={thisMembership?.isPlaying === false ? undefined : () => navigate(`/leagues/${membershipId}/info?settings=team`)}
                    onShare={thisMembership?.isPlaying && !predraft ? () => setSharingOn(location.pathname) : undefined}
                    onDownloadRoster={thisMembership?.isPlaying && !predraft ? () => downloadRoster(thisMembership) : undefined}
                    onAdmin={user.role === 'admin' ? () => navigate('/admin') : undefined}
                    onCopyInvite={
                        isHost && inviteCode
                            ? async () => {
                                  if (await copyText(inviteLink(inviteCode))) toast(`${leagueLinkName(thisMembership!.full)} copied`, 'success');
                                  else toast(`Couldn't copy the link. ${thisMembership!.full ? 'League' : 'Invite'} code: ${inviteCode}`, 'warning');
                              }
                            : undefined
                    }
                    hosting={isHost ? thisMembership : undefined}
                    onPost={() => navigate(`/leagues/${membershipId}/info?settings=announce`)}
                    onSpecLink={isHost && predraft && thisMembership?.league.draftStyle === 'live' ? () => setSpecOn(location.pathname) : undefined}
                />
                {/* Out of the header, which would cover the top of it. */}
                {thisMembership && specOn === location.pathname && createPortal(
                    <PageErrorBoundary path={location.pathname}>
                        <Suspense
                            fallback={
                                <Dialog open title="Spec link" onClose={() => setSpecOn(null)}>
                                    <LoadingIndicator />
                                </Dialog>
                            }
                        >
                            <SpecLinkDialog leagueId={thisMembership.leagueId} name={thisMembership.league.name} onClose={() => setSpecOn(null)} />
                        </Suspense>
                    </PageErrorBoundary>,
                    document.body
                )}
                {thisMembership && sharingOn === location.pathname && (
                    <PageErrorBoundary path={location.pathname}>
                        <Suspense
                            fallback={
                                <Dialog open title="Share team stats" onClose={() => setSharingOn(null)}>
                                    <LoadingIndicator />
                                </Dialog>
                            }
                        >
                            <ShareRosterDialog membership={thisMembership} onClose={() => setSharingOn(null)} />
                        </Suspense>
                    </PageErrorBoundary>
                )}
                <LeagueAccountMenu key={`account-${location.pathname}`} {...account} />
                {!predraft && <WeekArrows
                    key={`wk-${location.pathname}`}
                    week={viewedWeek}
                    min={1}
                    max={section === 'leaderboard' ? latestLocked : season.lastWeek}
                    onChange={goWeek}
                />}
                <DSAppHeader
                    logoHref="#/home"
                    phase="season"
                    activeTab={activeTab}
                    onTabChange={onSeasonTabChange(membershipId, viewedWeek)}
                    weeks={weekOptions}
                    activeWeek={viewedWeek}
                    onWeekChange={goWeek}
                    leagues={menuLeagues}
                    activeLeagueId={membershipId}
                    onLeagueChange={handleLeagueChange}
                />
            </div>
        );
    }

    // The draft room keeps its own full page, but it still belongs to a league.
    const draftRoomId = location.pathname.match(/^\/leagues\/(\d+)\/draft(?:\/practice)?\/?$/)?.[1] ?? null;

    // Joining is a one-off flow, so its header leaves out the league switcher.
    const joining = location.pathname.startsWith('/join');

    const switcher = <LeagueSwitcher leagues={menuLeagues} activeLeagueId={draftRoomId} onChange={handleLeagueChange} />;
    const canSwitch = !joining && myLeagues.length > 0;

    return (
        <div className={`app-header--authed${menuWaits ? ' app-header--menu-waits' : ''}`} onClickCapture={openLeagueSheet}>
            {leagueSheet(draftRoomId)}
            <header className="gds-app-header">
                <div className="gds-app-header__row">
                    {canSwitch && !draftRoomId ? (
                        // Outside a league there's no league icon to show, so the logo opens the list.
                        // The switcher can't hold a logo itself, so it's drawn on top of the button.
                        <div className="logo-switcher">
                            {switcher}
                            <span className="logo-switcher__logo" aria-hidden="true"><Logo /></span>
                        </div>
                    ) : (
                        <>
                            <Link to="/home" className="gds-app-header__logo-link">
                                <Logo />
                            </Link>
                            {canSwitch && switcher}
                        </>
                    )}
                    <div className="gds-app-header__actions">
                        <AccountMenu {...account} />
                    </div>
                </div>
            </header>
        </div>
    );
}
