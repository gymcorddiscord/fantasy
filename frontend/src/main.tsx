import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import 'gymcord-design-system/styles.css';
import './index.css';
import './styles/shared.css';
import { applyTheme, getInitialTheme } from './lib/theme';

// Apply the saved theme before React mounts so we don't flash the wrong colors.
applyTheme(getInitialTheme());

// The test site (beta branch, built with VITE_SITE_ENV=test) shows a banner
// so nobody mistakes it for the stable release. It shares the live database.
const isTestSite = import.meta.env.VITE_SITE_ENV === 'test';
if (isTestSite) document.title = `[TEST] ${document.title}`;

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
