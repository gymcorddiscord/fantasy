import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import 'gymcord-design-system/styles.css';
import './index.css';
import { applyTheme, getInitialTheme } from './lib/theme';

// Apply the saved theme before React mounts so we don't flash the wrong colors.
applyTheme(getInitialTheme());

// The test site (beta branch, built with VITE_SITE_ENV=test) shows a banner
// so nobody mistakes it for the stable release. It shares the live database.
const isTestSite = import.meta.env.VITE_SITE_ENV === 'test';
if (isTestSite) document.title = `[TEST] ${document.title}`;

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        {isTestSite && (
            <div className="test-site-banner" role="status">
                TEST SITE: changes here use the real database. Play in QA leagues.{' '}
                <a href="/gymcord-fantasy-web-app/">Go to the stable site</a>
            </div>
        )}
        <App />
    </React.StrictMode>
);
