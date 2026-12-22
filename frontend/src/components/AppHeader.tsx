import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    AppHeader as DSAppHeader,
    Logo,
    LoggedOutHeader,
    LeagueSwitcher,
    ThemeToggle,
    UserCircleIcon,
    PlusIcon,
    type AppHeaderTab,
    type LeagueOption,
    type WeekOption
} from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { applyTheme, getInitialTheme, Theme } from '../lib/theme';
import { api, LeagueMembership } from '../lib/api';
import { useSeason } from '../lib/SeasonContext';
import { weekRangeShort, weekStatus } from '../lib/season';
import { useModals } from '../lib/ModalsContext';
import { LeagueBadge } from './LeagueBadge';
import { WeekArrows } from './WeekArrows';
import { LeagueNavExtras } from './LeagueNavExtras';
import { useToast } from './Toast';
import { copyText, inviteLink } from '../lib/clipboard';
import { LEAGUES_CHANGED } from '../lib/firstRun';
import { withHostOverride } from '../lib/hostOverride';


/** The Draft tab only matters until rosters are set: once Week 1 locks, or an autodraft has run. */
function draftIsOver(m: LeagueMembership | undefined, preseason: boolean): boolean {
    if (!m) return false;
    if (!preseason) return true;
    return m.league.draftStyle === 'autodraft' && Boolean(m.league.autodraftCompletedAt);
}

export function AppHeader() {
    const { user, logout } = useAuth();
    const { openCreateLeague } = useModals();
    const toast = useToast();
    const navigate = useNavigate();
    const location = useLocation();
    const [theme, setTheme] = useState<Theme>(getInitialTheme());
    const [accountMenuOpen, setAccountMenuOpen] = useState(false);
    const accountRef = useRef<HTMLDivElement>(null);
    const [myLeagues, setMyLeagues] = useState<LeagueMembership[]>([]);
    const season = useSeason();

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

    // Fetched once per session (not per navigation) — only rendered into the
    // header on the Home page, but cheap enough to keep warm regardless.
    useEffect(() => {
        if (!user) {
            setMyLeagues([]);
            return;
        }
        let cancelled = false;
        const load = () =>
            api.myLeagues().then((leagues) => {
                if (!cancelled) setMyLeagues(leagues);
            });
        load();
        // Refetch after a league is created or joined, so the switcher lists it right away.
        window.addEventListener(LEAGUES_CHANGED, load);
        return () => {
            cancelled = true;
            window.removeEventListener(LEAGUES_CHANGED, load);
        };
    }, [user?.id]);

    // After the draft, a league's front door is Lineups rather than the Draft tab.
    useEffect(() => {
        const m = location.pathname.match(/^\/leagues\/(\d+)\/?$/);
        if (!m) return;
        const mem = myLeagues.find((x) => String(x.id) === m[1]);
        if (draftIsOver(mem, season.phase === 'preseason')) navigate(`/leagues/${m[1]}/lineups`, { replace: true });
    }, [location.pathname, myLeagues, season.phase, navigate]);

    // Real leagues, plus two synthetic entries so "Join a league" / "Create
    // a league" stay reachable from the same top-corner switcher now that
    // Home (where they used to live front-and-center) isn't the default
    // landing page anymore. The switcher has no other extension point.
    const leagueOptions: LeagueOption[] = useMemo(
        () => [
            ...myLeagues.map((m) => ({
                id: String(m.id),
                teamName: m.teamName,
                leagueName: m.league.name,
                icon: <LeagueBadge icon={m.league.leagueIcon} color1={m.teamColor1} color2={m.teamColor2} size="sm" />
            })),
            { id: '__join__', teamName: 'Join a league', leagueName: 'Use an invite link or code', icon: <PlusIcon size={16} /> },
            { id: '__create__', teamName: 'Create a league', leagueName: 'Host your own', icon: <PlusIcon size={16} /> }
        ],
        [myLeagues]
    );

    function handleLeagueChange(id: string) {
        if (id === '__join__') navigate('/join');
        else if (id === '__create__') openCreateLeague();
        else navigate(`/leagues/${id}`);
    }

    useEffect(() => {
        if (!accountMenuOpen) return;
        function onDocClick(e: MouseEvent) {
            if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountMenuOpen(false);
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') setAccountMenuOpen(false);
        }
        document.addEventListener('mousedown', onDocClick);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onDocClick);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [accountMenuOpen]);

    async function onLogout() {
        setAccountMenuOpen(false);
        await logout();
        navigate('/');
    }

    // Remember the last league opened, so /home can send people back to it.
    const lastLeagueId = location.pathname.match(/^\/leagues\/(\d+)/)?.[1];
    useEffect(() => {
        if (lastLeagueId && user) localStorage.setItem(`gymcord-last-league:${user.id}`, lastLeagueId);
    }, [lastLeagueId, user?.id]);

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
    const leagueMatch = location.pathname.match(/^\/leagues\/(\d+)(?:\/(lineups|leaderboard|trades|analytics|info|draft-results)(?:\/(\d+))?)?\/?$/);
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
        const activeTab = (section === 'info' || section === 'draft-results' ? 'gymnasts' : section) as AppHeaderTab;
        const thisMembership = myLeagues.find((m) => String(m.id) === membershipId);
        const isHost = withHostOverride(membershipId, Boolean(thisMembership && thisMembership.league.commissionerId === user.id));
        const goWeek = (week: number) =>
            section === 'leaderboard'
                ? navigate(`/leagues/${membershipId}/leaderboard?week=${week}`)
                : navigate(`/leagues/${membershipId}/lineups/${week}`);
        const hideDraft = draftIsOver(thisMembership, season.phase === 'preseason');
        // Until an autodraft runs there are no lineups to set, so the week pill just says Preseason.
        const predraft = Boolean(thisMembership && thisMembership.league.draftStyle === 'autodraft' && !thisMembership.league.autodraftCompletedAt);
        const weekOpen = weekOptions.find((w) => w.value === viewedWeek)?.statusLabel === 'OPEN';
        return (
            <div className={`app-header--authed${hideDraft ? ' app-header--no-draft' : ''}${predraft ? ' app-header--predraft' : ''}${weekOpen ? ' app-header--week-open' : ''}`}>
                <LeagueNavExtras
                    key={location.pathname}
                    active={section === 'info' || section === 'draft-results'}
                    isHost={isHost}
                    onInfo={() => navigate(`/leagues/${membershipId}/info`)}
                    onDraftResults={
                        thisMembership?.league.autodraftCompletedAt
                            ? () => navigate(`/leagues/${membershipId}/draft-results`)
                            : undefined
                    }
                    onLeagueSettings={() => navigate(`/leagues/${membershipId}/info?settings=league`)}
                    onTeamSettings={thisMembership?.isPlaying === false ? undefined : () => navigate(`/leagues/${membershipId}/info?settings=team`)}
                    onGymnastStats={() => navigate('/gymnasts')}
                    onAdmin={user.role === 'admin' ? () => navigate('/admin') : undefined}
                    onCopyInvite={
                        thisMembership
                            ? async () => {
                                  if (await copyText(inviteLink(thisMembership.league.joinCode))) toast('Invite link copied', 'success');
                                  else toast(`Couldn't copy the link. Invite code: ${thisMembership.league.joinCode}`, 'warning');
                              }
                            : undefined
                    }
                />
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
                    leagues={leagueOptions}
                    activeLeagueId={membershipId}
                    onLeagueChange={handleLeagueChange}
                    theme={theme}
                    onThemeToggle={setTheme}
                    onLogOut={onLogout}
                />
            </div>
        );
    }

    // Join League is a one-off flow with no section/week of its own to
    // navigate — no tabs, no week switcher, just enough header to keep
    // branding/theme/account reachable while the player's attention is on
    // the wizard. (Create League and Build Your Roster used to be routes
    // handled the same way here; they're modals now — see ModalsContext —
    // so they layer on top of whatever page's header is already showing.)
    if (location.pathname.startsWith('/join')) {
        return (
            <div className="app-header--authed">
                <DSAppHeader logoHref="#/home" hideNav theme={theme} onThemeToggle={setTheme} onLogOut={onLogout} />
            </div>
        );
    }

    if (location.pathname.startsWith('/credits')) {
        return (
            <div className="app-header--authed">
                <DSAppHeader logoHref="#/home" phase="standard" theme={theme} onThemeToggle={setTheme} onLogOut={onLogout} />
            </div>
        );
    }
    // The draft room keeps its own full page, but it still belongs to a league.
    const draftRoomId = location.pathname.match(/^\/leagues\/(\d+)\/draft\/?$/)?.[1] ?? null;

    return (
        <div className={`app-header--authed${draftRoomId ? '' : ' app-header--no-league'}`}>
            <header className="gds-app-header">
                <div className="gds-app-header__row">
                    <Link to="/home" className="gds-app-header__logo-link">
                        <Logo />
                    </Link>
                    {myLeagues.length > 0 && (
                        <LeagueSwitcher leagues={leagueOptions} activeLeagueId={draftRoomId} onChange={handleLeagueChange} />
                    )}
                    <div className="gds-app-header__actions">
                        <ThemeToggle theme={theme} onToggle={setTheme} />
                        <div className="gds-dropdown" ref={accountRef}>
                            <button
                                type="button"
                                className="gds-app-header__account"
                                aria-label="Account"
                                aria-expanded={accountMenuOpen}
                                onClick={() => setAccountMenuOpen((o) => !o)}
                            >
                                <UserCircleIcon size={26} />
                            </button>
                            {accountMenuOpen ? (
                                <div className="gds-dropdown__menu gds-app-header__account-menu" role="menu">
                                    <div className="app-header-account-name">{user.displayName}</div>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="gds-dropdown__item"
                                        onClick={() => {
                                            setAccountMenuOpen(false);
                                            navigate('/gymnasts');
                                        }}
                                    >
                                        Gymnast stats
                                    </button>
                                    {user.role === 'admin' && (
                                        <button
                                            type="button"
                                            role="menuitem"
                                            className="gds-dropdown__item"
                                            onClick={() => {
                                                setAccountMenuOpen(false);
                                                navigate('/admin');
                                            }}
                                        >
                                            Admin
                                        </button>
                                    )}
                                    <button type="button" role="menuitem" className="gds-dropdown__item" onClick={onLogout}>
                                        Log out
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    </div>
                </div>
            </header>
        </div>
    );
}
