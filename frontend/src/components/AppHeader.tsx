import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useLayoutEffect, useMemo, useState, type MouseEvent } from 'react';
import {
    AppHeader as DSAppHeader,
    Logo,
    LoggedOutHeader,
    LeagueSwitcher,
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
import { AccountMenu, LeagueAccountMenu } from './AccountMenu';
import { WeekArrows } from './WeekArrows';
import { LeagueNavExtras } from './LeagueNavExtras';
import { LEAGUE_SHEET_QUERY, LeagueSheet } from './LeagueSheet';
import { useToast } from './Toast';
import { copyText, inviteLink } from '../lib/clipboard';
import { LEAGUES_CHANGED } from '../lib/firstRun';
import { withHostOverride } from '../lib/hostOverride';
import { isPreDraft } from '../lib/predraft';
import { rememberPage } from '../lib/lastPage';
import { lineupsNeeded } from '../lib/lineupsNeeded';
import { useMediaQuery } from '../lib/useMediaQuery';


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
    const [needLineups, setNeedLineups] = useState<Set<number>>(new Set());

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

    // Looked up each time the list opens, so a lineup just set drops its label. If it fails, the list still works.
    useEffect(() => {
        if (!leaguesOpen) return;
        let cancelled = false;
        const show = (ids: Set<number>) => !cancelled && setNeedLineups(ids);
        lineupsNeeded(myLeagues, season).then(show, () => show(new Set()));
        return () => {
            cancelled = true;
        };
        // The season clock ticks every 30 seconds. Only a new week matters here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [leaguesOpen, myLeagues, season.season, season.week, season.phase]);

    // On phones the switcher opens a full screen list instead of the design system's menu. The menu
    // opens itself, so take the tap before it gets there.
    function openLeagueSheet(e: MouseEvent) {
        if (!phone || !(e.target as Element).closest('.gds-league-switcher')) return;
        e.stopPropagation();
        setLeaguesOpen(true);
    }

    function leagueSheet(activeLeagueId: string | null) {
        if (!phone || !leaguesOpen) return null;
        const go = (id: string) => {
            setLeaguesOpen(false);
            if (needLineups.has(Number(id))) navigate(`/leagues/${id}/lineups`);
            else if (id !== activeLeagueId) handleLeagueChange(id);
        };
        return (
            <LeagueSheet
                leagues={leagueOptions.filter((l) => !l.id.startsWith('__'))}
                activeLeagueId={activeLeagueId}
                needLineups={needLineups}
                onPick={go}
                onJoin={() => go('__join__')}
                onCreate={() => go('__create__')}
                onClose={() => setLeaguesOpen(false)}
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
            <div className={`app-header--authed${hideDraft ? ' app-header--no-draft' : ''}${predraft ? ' app-header--predraft' : ''}${weekOpen ? ' app-header--week-open' : ''}`} onClickCapture={openLeagueSheet}>
                {leagueSheet(membershipId)}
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
                    onAdmin={user.role === 'admin' ? () => navigate('/admin') : undefined}
                    onCopyInvite={
                        isHost && inviteCode
                            ? async () => {
                                  if (await copyText(inviteLink(inviteCode))) toast('Invite link copied', 'success');
                                  else toast(`Couldn't copy the link. Invite code: ${inviteCode}`, 'warning');
                              }
                            : undefined
                    }
                />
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
                    leagues={leagueOptions}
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

    return (
        <div className={`app-header--authed${draftRoomId ? '' : ' app-header--no-league'}`} onClickCapture={openLeagueSheet}>
            {leagueSheet(draftRoomId)}
            <header className="gds-app-header">
                <div className="gds-app-header__row">
                    <Link to="/home" className="gds-app-header__logo-link">
                        <Logo />
                    </Link>
                    {!joining && myLeagues.length > 0 && (
                        <LeagueSwitcher leagues={leagueOptions} activeLeagueId={draftRoomId} onChange={handleLeagueChange} />
                    )}
                    <div className="gds-app-header__actions">
                        <AccountMenu {...account} />
                    </div>
                </div>
            </header>
        </div>
    );
}
