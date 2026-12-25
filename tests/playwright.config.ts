import { defineConfig, devices } from '@playwright/test';
import { PORTS } from './lib/ports.mjs';

const beta = `http://localhost:${PORTS.beta}`;
const live = `http://localhost:${PORTS.live}`;
// The size of a common Android phone. What fits here fits on bigger phones too.
const phone = { ...devices['Pixel 7'], viewport: { width: 360, height: 700 }, deviceScaleFactor: 1 };
const computer = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 850 } };

export default defineConfig({
    testDir: 'site',
    globalSetup: './lib/site-setup.ts',
    outputDir: 'test-results',
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    // No second tries: a test that only sometimes passes gets fixed.
    retries: 0,
    workers: process.env.CI ? 3 : undefined,
    timeout: 45_000,
    expect: { timeout: 10_000 },
    reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        timezoneId: 'America/New_York',
        locale: 'en-US',
        actionTimeout: 10_000,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        // Set CHROMIUM to use a browser that's already installed.
        launchOptions: { executablePath: process.env.CHROMIUM || undefined }
    },
    projects: [
        { name: 'phone', testIgnore: ['live-site.test.ts', 'speed.test.ts'], use: { ...phone, baseURL: beta } },
        { name: 'computer', testIgnore: ['live-site.test.ts', 'speed.test.ts'], use: { ...computer, baseURL: beta } },
        { name: 'live', testMatch: 'live-site.test.ts', use: { ...phone, baseURL: live } },
        // One at a time, on its own, so other tests don't slow it down.
        { name: 'speed', testMatch: 'speed.test.ts', fullyParallel: false, workers: 1, use: { ...phone, baseURL: beta } }
    ]
});
