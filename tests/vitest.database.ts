import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        setupFiles: './lib/window.ts',
        include: ['database/**/*.test.ts'],
        env: { VITE_SUPABASE_URL: 'http://localhost:1', VITE_SUPABASE_ANON_KEY: 'none' },
        globalSetup: 'database/setup.ts',
        // The files share one database clock.
        fileParallelism: false,
        testTimeout: 20000,
        hookTimeout: 60000
    }
});
