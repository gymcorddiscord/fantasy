import { defineConfig } from 'vitest/config';
import { siteVersion } from '../frontend/siteVersion';

// Nothing in a unit test may reach a database, so the address leads nowhere.
export default defineConfig({
    define: { __SITE_VERSION__: JSON.stringify(siteVersion()) },
    test: {
        setupFiles: './lib/window.ts',
        include: ['unit/**/*.test.ts'],
        env: { VITE_SUPABASE_URL: 'http://localhost:1', VITE_SUPABASE_ANON_KEY: 'none', TZ: 'America/New_York' }
    }
});
