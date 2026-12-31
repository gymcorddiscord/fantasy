import React from 'react';
import ReactDOM from 'react-dom/client';
// Page styles all load up front, ahead of the shared ones below, although the
// pages themselves load on demand. The order decides which rule wins.
import './styles/tour.css';
import './styles/home.css';
import './styles/trades.css';
import './styles/league.css';
import './styles/lineups.css';
import './styles/leaderboard.css';
import './styles/analytics.css';
import './styles/info.css';
import './styles/announce.css';
import './styles/live-draft.css';
import './styles/draft-results.css';
import './styles/draft-board.css';
import './styles/admin.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
// Fonts are served from this site, not Google, so visitors' IP addresses aren't sent to Google.
import '@fontsource/m-plus-1p/latin-400.css';
import '@fontsource/m-plus-1p/latin-500.css';
import '@fontsource/m-plus-1p/latin-700.css';
import '@fontsource/m-plus-1p/latin-800.css';
import './styles/fonts.css';
import '@fontsource/space-mono/latin-400.css';
import '@fontsource/space-mono/latin-700.css';
import 'gymcord-design-system/styles.css';
import './styles/text.css';
import './index.css';
import './styles/shared.css';
import './styles/league-sheet.css';
import './styles/tab-icons.css';
import './styles/pull-to-refresh.css';
import './styles/screens.css'; // after the rest, so its rules win
import { applyTheme, getInitialTheme } from './lib/theme';
import { startHomeScreenSupport } from './lib/homeScreen';
import { tidyFreshPage } from './lib/freshPage';
import { startBackButton } from './lib/backButton';

// Apply the saved theme before React mounts so we don't flash the wrong colors.
applyTheme(getInitialTheme());
tidyFreshPage();
startHomeScreenSupport();
startBackButton();

// The test site (beta branch, built with VITE_SITE_ENV=test) shows a banner
// so nobody mistakes it for the stable release. It shares the live database.
const isTestSite = import.meta.env.VITE_SITE_ENV === 'test';
if (isTestSite) document.title = `[TEST] ${document.title}`;

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <ErrorBoundary>
            <App />
        </ErrorBoundary>
    </React.StrictMode>
);
