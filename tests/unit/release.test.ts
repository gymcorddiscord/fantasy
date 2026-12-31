import { describe, expect, it, vi } from 'vitest';

async function releases(env: string) {
    vi.resetModules();
    vi.stubEnv('VITE_SITE_ENV', env);
    vi.stubEnv('DEV', false);
    const { RELEASES } = await import('../../frontend/src/lib/changelog');
    const { CURRENT_VERSION } = await import('../../frontend/src/lib/version');
    const { LIVE_DRAFTS } = await import('../../frontend/src/lib/liveDraft');
    vi.unstubAllEnvs();
    return { RELEASES, CURRENT_VERSION, LIVE_DRAFTS };
}

const number = (v: string) => v.slice(1).split('.').map(Number).reduce((n, part) => n * 1000 + part, 0) * (v.split('.').length === 3 ? 1000 : 1);

const lines = (r: { changes?: string[]; designFixes?: string[]; fixes?: string[] }) => [...(r.changes ?? []), ...(r.designFixes ?? []), ...(r.fixes ?? [])];

describe('the Updates page', () => {
    it.each(['test', ''])('has something to say about each version, and says it once (site "%s")', async (env) => {
        for (const release of (await releases(env)).RELEASES) {
            const all = lines(release);
            expect(all.length, release.version).toBeGreaterThan(0);
            expect(new Set(all).size, release.version).toBe(all.length);
        }
    });

    it.each(['test', ''])('lists each version once, newest first (site "%s")', async (env) => {
        const versions = (await releases(env)).RELEASES.map((r) => r.version);
        expect(new Set(versions).size).toBe(versions.length);
        expect(versions).toEqual([...versions].sort((a, b) => number(b) - number(a)));
    });

    it('doesn’t mention unreleased features on the live site', async () => {
        const live = await releases('');
        const words = live.RELEASES.flatMap(lines).join('\n');
        expect(words).not.toMatch(/test site|test date|sample score/i);
        if (!live.LIVE_DRAFTS) expect(words).not.toMatch(/live draft|practice draft/i);
    });

    it('has the version shown in the footer on top', async () => {
        const live = await releases('');
        expect(live.CURRENT_VERSION).toBe(live.RELEASES[0].version);
    });
});
