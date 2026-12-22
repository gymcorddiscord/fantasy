/** Builds the site twice, pointed at the test copy: as the beta (with test features) and as the live site. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTS } from './ports.mjs';

const TESTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const build = (name, port, env) =>
    new Promise((resolve, reject) => {
        const child = spawn('npx', ['vite', 'build', '--outDir', path.join(TESTS, '.sites', name), '--emptyOutDir', '--logLevel', 'warn'], {
            cwd: path.join(TESTS, '../frontend'),
            env: { ...process.env, VITE_SITE_ENV: '', VITE_SUPABASE_URL: `http://localhost:${port}`, VITE_SUPABASE_ANON_KEY: 'none', ...env },
            stdio: 'inherit'
        });
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`The ${name} build failed`))));
    });

await Promise.all([build('beta', PORTS.beta, { VITE_SITE_ENV: 'test' }), build('live', PORTS.live, {})]);
