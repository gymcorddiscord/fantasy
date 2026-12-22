import { defineConfig } from 'vitest/config';

// Nothing in a unit test may reach a database, so the address leads nowhere.
export default defineConfig({
    test: {
        setupFiles: './lib/window.ts',
        include: ['unit/**/*.test.ts'],
        env: { VITE_SUPABASE_URL: 'http://localhost:1', VITE_SUPABASE_ANON_KEY: 'none', TZ: 'America/New_York' }
    }
});
