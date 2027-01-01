import { HashRouter, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { LoadingIndicator } from 'gymcord-design-system';
import { Dialog } from './components/Dialog';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { canTypeScores } from './lib/roles';
import { ModalsProvider } from './lib/ModalsContext';
import { SeasonProvider } from './lib/SeasonContext';
import { ToastProvider } from './components/Toast';
import { TestSiteBanner } from './components/TestSiteBanner';
import { AppHeader } from './components/AppHeader';
import { FirstTimeTips } from './components/FirstTimeTips';
import { DraftDeadline } from './components/DraftDeadline';
import { WhatsNew } from './components/WhatsNew';
import { HostNews } from './components/HostNews';
import { Footer } from './components/Footer';
import { Landing } from './pages/Landing';
import { MembersOnly } from './pages/MembersOnly';
import { IS_TEST_SITE } from './lib/season';
import { LIVE_DRAFTS } from './lib/liveDraft';
import { createLink, takePendingCreate, takePendingJoinCode, takePendingLeague, takePendingStats, takePendingWatch } from './lib/pendingJoin';
import { api } from './lib/api';
import { leagueStartPage } from './lib/predraft';
import { ReactElement, Suspense, useEffect, useState } from 'react';
import { lazyPage, PageErrorBoundary, whenIdle } from './lib/lazyPage';
import { useModals } from './lib/ModalsContext';
import { checkService, useRecoveries, whenServiceIsBack } from './lib/outage';
import { announceLeaguesChanged } from './lib/firstRun';
import { PullToRefresh } from './components/PullToRefresh';
import { OutageNotice } from './components/OutageNotice';
import { ClosedBar, SiteClosed } from './components/SiteClosed';
import { startSiteSwitch, useReopenings, useSiteSwitch } from './lib/siteSwitch';
import { refreshAll } from './lib/refresh';
import { startBackToTab } from './lib/backToTab';
import { useBackButtonTidy } from './lib/backButton';

const Home = lazyPage(() => import('./pages/Home'), 'Home');
const Gymnasts = lazyPage(() => import('./pages/Gymnasts'), 'Gymnasts');
const Injuries = lazyPage(() => import('./pages/Injuries'), 'Injuries');
const AllTeams = lazyPage(() => import('./pages/AllTeams'), 'AllTeams');
const CreateLeague = lazyPage(() => import('./pages/CreateLeague'), 'CreateLeague');
const JoinLeague = lazyPage(() => import('./pages/JoinLeague'), 'JoinLeague');
const LeagueLink = lazyPage(() => import('./pages/LeagueLink'), 'LeagueLink');
const CreateLink = lazyPage(() => import('./pages/CreateLink'), 'CreateLink');
const StatsLogin = lazyPage(() => import('./pages/StatsLogin'), 'StatsLogin');
const ViewLeague = lazyPage(() => import('./pages/ViewLeague'), 'ViewLeague');
const AddGymnasts = lazyPage(() => import('./pages/AddGymnasts'), 'AddGymnasts');
const Lineups = lazyPage(() => import('./pages/Lineups'), 'Lineups');
const Leaderboard = lazyPage(() => import('./pages/Leaderboard'), 'Leaderboard');
const Analytics = lazyPage(() => import('./pages/Analytics'), 'Analytics');
const LeagueInfo = lazyPage(() => import('./pages/LeagueInfo'), 'LeagueInfo');
const DraftResults = lazyPage(() => import('./pages/DraftResults'), 'DraftResults');
const Trades = lazyPage(() => import('./pages/Trades'), 'Trades');
const Aliases = lazyPage(() => import('./pages/Aliases'), 'Aliases');
const Reveal = lazyPage(() => import('./pages/Reveal'), 'Reveal');
const LiveDraft = lazyPage(() => import('./pages/LiveDraft'), 'LiveDraft');
const PracticeLiveDraft = lazyPage(() => import('./pages/LiveDraft'), 'PracticeLiveDraft');
const WatchDraft = lazyPage(() => import('./pages/WatchDraft'), 'WatchDraft');
const LiveDraftEntry = lazyPage(() => import('./pages/LiveDraft'), 'LiveDraftEntry');
const Credits = lazyPage(() => import('./pages/Credits'), 'Credits');
const Faq = lazyPage(() => import('./pages/Faq'), 'Faq');
const Why = lazyPage(() => import('./pages/Why'), 'Why');
const Feedback = lazyPage(() => import('./pages/Feedback'), 'Feedback');
const Updates = lazyPage(() => import('./pages/Updates'), 'Updates');
const AddToPhone = lazyPage(() => import('./pages/AddToPhone'), 'AddToPhone');
const AdminScoresImport = lazyPage(() => import('./pages/AdminScoresImport'), 'AdminScoresImport');
const Admin = lazyPage(() => import('./pages/Admin'), 'Admin');
const TypeScores = lazyPage(() => import('./pages/TypeScores'), 'TypeScores');

// The league tabs people flip between. Fetched quietly after the first page
// is up, so the first tap on each one is instant.
const LEAGUE_TABS = [Lineups, Leaderboard, Trades, ViewLeague, Analytics, LeagueInfo];

// HashRouter (not BrowserRouter) because this deploys as a static site on
// GitHub Pages, which has no server-side rewrite rule for deep links —
// refreshing /gymnasts directly would 404 without one. Hash routes
// (/#/gymnasts) always resolve to index.html.

// Local-only escape hatch so pages behind RequireAuth can be previewed
// without a real Discord login. Gated on both dev mode and an explicit env
// flag so it can never activate in a deployed build. Set
// VITE_DEV_BYPASS_AUTH=true in frontend/.env.local (gitignored) to enable.
const DEV_BYPASS_AUTH = import.meta.env.DEV && import.meta.env.VITE_DEV_BYPASS_AUTH === 'true';

function PageLoader() {
    return (
        <div className="full-page-loader">
            <LoadingIndicator />
        </div>
    );
}

/** `login` is what people see who aren't logged in. Without it they go to the front page. */
function RequireAuth({ children, login = <Navigate to="/" replace /> }: { children: ReactElement; login?: ReactElement }) {
    const { user, outsider, loading } = useAuth();
    if (DEV_BYPASS_AUTH) return children;
    if (loading) return <PageLoader />;
    if (outsider) return <MembersOnly />;
    if (!user) return login;
    return children;
}

/** Joining a league works logged out (it asks for a login partway), so it only turns outsiders away. */
function MembersOrVisitors({ children }: { children: ReactElement }) {
    const { outsider } = useAuth();
    return outsider ? <MembersOnly /> : children;
}

function RequireAdmin({ children }: { children: ReactElement }) {
    const { user, outsider, loading } = useAuth();
    if (DEV_BYPASS_AUTH) return children;
    if (loading) return <PageLoader />;
    if (outsider) return <MembersOnly />;
    if (!user) return <Navigate to="/" replace />;
    if (user.role !== 'admin') return <Navigate to="/home" replace />;
    return children;
}

function RequireScores({ children }: { children: ReactElement }) {
    const { user } = useAuth();
    return <RequireAuth>{canTypeScores(user?.role) ? children : <Navigate to="/home" replace />}</RequireAuth>;
}

// Resolves where a signed-in user's "default view" should be: a pending
// invite first, then their league (Draft tab before the draft, Lineups
// after), else Join. `target` is `undefined` while resolving.
function useDefaultLeagueTarget(): string | null | undefined {
    const { user } = useAuth();
    const [target, setTarget] = useState<string | null | undefined>(undefined);

    useEffect(() => {
        if (!user) {
            setTarget(undefined);
            return;
        }
        let cancelled = false;
        (async () => {
            const pendingCode = takePendingJoinCode();
            if (pendingCode) {
                if (!cancelled) setTarget(`/join/${pendingCode}`);
                return;
            }
            const pendingLeague = takePendingLeague();
            if (pendingLeague) {
                if (!cancelled) setTarget(`/league/${pendingLeague}`);
                return;
            }
            const pendingWatch = takePendingWatch();
            if (pendingWatch) {
                if (!cancelled) setTarget(`/watch/${pendingWatch}`);
                return;
            }
            const pendingCreate = takePendingCreate();
            if (pendingCreate !== null) {
                if (!cancelled) setTarget(createLink(pendingCreate));
                return;
            }
            const pendingStats = takePendingStats();
            if (pendingStats) {
                if (!cancelled) setTarget(pendingStats);
                return;
            }
            // Signed-in people never see the Home dashboard. League members
            // land on the Draft tab while their draft is still ahead, else on
            // Lineups; anyone with no league goes to Join, which also offers
            // Create. Retry once so a blip doesn't strand anyone.
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const leagues = await api.myLeagues();
                    if (cancelled) return;
                    if (leagues.length === 0) {
                        setTarget('/join');
                        return;
                    }
                    const last = Number(localStorage.getItem(`gymcord-last-league:${user.id}`));
                    const pick = leagues.find((l) => l.id === last) ?? leagues.find((l) => l.isPlaying) ?? leagues[0];
                    setTarget(leagueStartPage(pick));
                    return;
                } catch {
                    // Someone with a team must not land on "Join a league" because the database is down.
                    if ((await checkService()) !== 'none') {
                        await whenServiceIsBack();
                        attempt = -1;
                    }
                    if (cancelled) return;
                }
            }
            // Couldn't load leagues: reopen the last one if we know it,
            // else Join. Never the dashboard.
            const lastSeen = Number(localStorage.getItem(`gymcord-last-league:${user.id}`));
            if (!cancelled) setTarget(lastSeen ? `/leagues/${lastSeen}/lineups` : '/join');
        })();
        return () => {
            cancelled = true;
        };
    }, [user]);

    return target;
}

// After Discord OAuth, Supabase redirects to the bare site root (see
// AuthContext.signInWithDiscord) rather than a specific route. Once that
// lands here and a session is picked up, send signed-in users on to their
// default view (see useDefaultLeagueTarget) — /home as the final fallback
// only, never as a redirect target of its own (see HomeRoute below).
function RedirectIfAuthed({ children }: { children: ReactElement }) {
    const { user, outsider, loading } = useAuth();
    const target = useDefaultLeagueTarget();

    if (loading) return <PageLoader />;
    if (outsider) return <MembersOnly />;
    if (user) {
        if (target === undefined) return <PageLoader />;
        return <Navigate to={target ?? '/home'} replace />;
    }
    return children;
}

// /home itself (reachable via the logo, the Draft tab, and direct links)
// redirects the same way — to whichever league's Lineups page a user
// should land on. Only renders the real Home dashboard once resolution
// comes back with nowhere better to go, so this can never loop with the
// '/home' fallback in RedirectIfAuthed above.
function HomeRoute() {
    const target = useDefaultLeagueTarget();
    if (target === undefined) return <PageLoader />;
    if (target) return <Navigate to={target} replace />;
    return <Home />;
}

/** Create League and Build Your Roster: downloaded the first time one opens, then kept so they hold their place. */
function ShellModals() {
    const { createLeagueOpen, closeCreateLeague, rosterMembershipId, closeRoster } = useModals();
    const [used, setUsed] = useState({ create: false, roster: false });
    const create = used.create || createLeagueOpen;
    const roster = used.roster || rosterMembershipId !== null;
    if (create !== used.create || roster !== used.roster) setUsed({ create, roster });
    return (
        <Suspense
            fallback={
                // Only while one is open: a tap gets an answer right away, even on a slow connection.
                (createLeagueOpen || rosterMembershipId !== null) && (
                    <Dialog open size="lg" ariaLabel="Loading" onClose={createLeagueOpen ? closeCreateLeague : closeRoster}>
                        <PageLoader />
                    </Dialog>
                )
            }
        >
            {create && <CreateLeague />}
            {roster && <AddGymnasts />}
        </Suspense>
    );
}

/** Pages with nothing to change on them. They stay open while the site is closed. */
const ALWAYS_OPEN = ['/why', '/faq', '/feedback', '/credits', '/updates', '/add-to-phone'];

function Shell() {
    useBackButtonTidy();
    const { user, loading } = useAuth();
    const { pathname } = useLocation();
    const signedIn = Boolean(user);
    useEffect(() => {
        if (!signedIn) return;
        return whenIdle(() => LEAGUE_TABS.forEach((page) => page.preload()));
    }, [signedIn]);
    // When the database comes back, reload the header's leagues and any page that got stuck. A page that's working is left alone.
    const recoveries = useRecoveries();
    const [pageKey, setPageKey] = useState(0);
    useEffect(() => {
        if (recoveries === 0) return;
        announceLeaguesChanged();
        if (document.querySelector('.full-page-loader, [data-load-failed]')) setPageKey((k) => k + 1);
    }, [recoveries]);
    // The "under construction" switch. Site admins still see the site, so they can check it before it opens.
    const { closed, message } = useSiteSwitch();
    const isAdmin = user?.role === 'admin';
    const shut = closed && !loading && !isAdmin && !ALWAYS_OPEN.includes(pathname);
    useEffect(startSiteSwitch, []);
    useEffect(startBackToTab, []);
    const reopenings = useReopenings();
    useEffect(() => {
        if (reopenings === 0) return;
        announceLeaguesChanged();
        void refreshAll().catch(() => {});
    }, [reopenings]);
    return (
        <div className={`app-shell${shut ? ' app-shell--closed' : ''}${pathname === '/all-teams' ? ' app-shell--own-top' : ''}`}>
            <TestSiteBanner />
            {shut && <SiteClosed message={message} />}
            <AppHeader />
            {closed && isAdmin && <ClosedBar />}
            <OutageNotice />
            <PullToRefresh />
            {/* Create League and Build Your Roster are modals, not routes —
                mounted here so opening either one never navigates away from
                (and loses) whatever page is showing underneath. Each renders
                nothing until its own open state (from ModalsContext) says
                otherwise. */}
            <PageErrorBoundary path={pathname}>
                <ShellModals />
            </PageErrorBoundary>
            {!closed && <FirstTimeTips />}
            {!closed && <DraftDeadline />}
            {!closed && <WhatsNew />}
            {!closed && <HostNews />}
            {loading ? (
                <PageLoader />
            ) : (
                <PageErrorBoundary key={pageKey} path={pathname}>
                    <Suspense fallback={<PageLoader />}>
                        <Routes>
                            <Route
                                path="/"
                                element={
                                    <RedirectIfAuthed>
                                        <Landing />
                                    </RedirectIfAuthed>
                                }
                            />
                            {/* Sign-in lives on the landing page now; old links land there. */}
                            <Route path="/login" element={<Navigate to="/" replace />} />
                            <Route path="/register" element={<Navigate to="/" replace />} />
                            <Route
                                path="/home"
                                element={
                                    <RequireAuth>
                                        <HomeRoute />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/gymnasts"
                                element={
                                    <RequireAuth login={<StatsLogin />}>
                                        <Gymnasts />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/injuries"
                                element={
                                    <RequireAuth login={<StatsLogin />}>
                                        <Injuries />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/all-teams"
                                element={
                                    <RequireAuth>
                                        <AllTeams />
                                    </RequireAuth>
                                }
                            />
                            {/* Gymnast stats used to be open to everyone here. Old links go to the page members see. */}
                            <Route path="/public/gymnasts" element={<Navigate to="/gymnasts" replace />} />
                            <Route
                                path="/admin"
                                element={
                                    <RequireAdmin>
                                        <Admin />
                                    </RequireAdmin>
                                }
                            />
                            <Route
                                path="/scores"
                                element={
                                    <RequireScores>
                                        <TypeScores />
                                    </RequireScores>
                                }
                            />
                            <Route
                                path="/admin/scores-import"
                                element={
                                    <RequireAdmin>
                                        <AdminScoresImport />
                                    </RequireAdmin>
                                }
                            />
                            <Route
                                path="/join"
                                element={
                                    <MembersOrVisitors>
                                        <JoinLeague />
                                    </MembersOrVisitors>
                                }
                            />
                            <Route
                                path="/join/:code"
                                element={
                                    <MembersOrVisitors>
                                        <JoinLeague />
                                    </MembersOrVisitors>
                                }
                            />
                            {/* The link in a league's Discord channel: one address that opens each person's own team. */}
                            <Route
                                path="/league/:leagueId"
                                element={
                                    <MembersOrVisitors>
                                        <LeagueLink />
                                    </MembersOrVisitors>
                                }
                            />
                            {/* The spec link a league host shares: their live draft, just to look at. */}
                            <Route
                                path="/watch/:code"
                                element={
                                    <MembersOrVisitors>
                                        <WatchDraft />
                                    </MembersOrVisitors>
                                }
                            />
                            {/* The host page's button: opens the Create a league form. */}
                            <Route
                                path="/create"
                                element={
                                    <MembersOrVisitors>
                                        <CreateLink />
                                    </MembersOrVisitors>
                                }
                            />
                            <Route
                                path="/league/:leagueId/draft"
                                element={
                                    <MembersOrVisitors>
                                        <LeagueLink />
                                    </MembersOrVisitors>
                                }
                            />
                            <Route
                                path="/league/:leagueId/trades"
                                element={
                                    <MembersOrVisitors>
                                        <LeagueLink />
                                    </MembersOrVisitors>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId"
                                element={
                                    <RequireAuth>
                                        <ViewLeague />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/lineups"
                                element={
                                    <RequireAuth>
                                        <Lineups />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/lineups/:week"
                                element={
                                    <RequireAuth>
                                        <Lineups />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/leaderboard"
                                element={
                                    <RequireAuth>
                                        <Leaderboard />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/trades"
                                element={
                                    <RequireAuth>
                                        <Trades />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/analytics"
                                element={
                                    <RequireAuth>
                                        <Analytics />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/info"
                                element={
                                    <RequireAuth>
                                        <LeagueInfo />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/draft-results"
                                element={
                                    <RequireAuth>
                                        <DraftResults />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/aliases"
                                element={
                                    <RequireAuth>
                                        <Aliases />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/leagues/:membershipId/reveal"
                                element={
                                    <RequireAuth>
                                        <Reveal />
                                    </RequireAuth>
                                }
                            />
                            {/* Leagues that chose a live draft hold it at /draft, and can practice at /draft/practice. /live-draft is a sample, test site only. */}
                            {IS_TEST_SITE && <Route path="/live-draft" element={<LiveDraftEntry />} />}
                            <Route
                                path="/leagues/:membershipId/draft"
                                element={
                                    <RequireAuth>
                                        <LiveDraft />
                                    </RequireAuth>
                                }
                            />
                            {LIVE_DRAFTS && (
                                <Route
                                    path="/leagues/:membershipId/draft/practice"
                                    element={
                                        <RequireAuth>
                                            <PracticeLiveDraft />
                                        </RequireAuth>
                                    }
                                />
                            )}
                            <Route path="/why" element={<Why />} />
                            <Route path="/faq" element={<Faq />} />
                            <Route path="/feedback" element={<Feedback />} />
                            <Route path="/credits" element={<Credits />} />
                            <Route path="/updates" element={<Updates />} />
                            <Route path="/add-to-phone" element={<AddToPhone />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                        </Routes>
                    </Suspense>
                </PageErrorBoundary>
            )}
            <Footer />
        </div>
    );
}

export default function App() {
    return (
        <HashRouter>
            <AuthProvider>
                <SeasonProvider>
                    <ToastProvider>
                        <ModalsProvider>
                            <Shell />
                        </ModalsProvider>
                    </ToastProvider>
                </SeasonProvider>
            </AuthProvider>
        </HashRouter>
    );
}
