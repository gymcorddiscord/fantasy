/**
 * A throwaway copy of everything the site talks to: Postgres, the Supabase
 * data API (PostgREST), a made-up login, and the built site. All of it runs on
 * this computer and is deleted afterwards. Nothing here knows the address of
 * the real database.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import pg from 'pg';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DB_FILES = path.join(HERE, '../db');
const MIGRATIONS = path.join(HERE, '../../db/migrations');
const JWT_SECRET = 'throwaway-secret-for-tests-on-this-computer-only';

const POSTGREST = {
    version: 'v12.2.3',
    sha256: '9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c'
};

/** Moments the tests run at. Week 1 locks Fri Jan 8 2027, 9 AM Eastern. */
export const PRESEASON = '2026-12-28T17:00:00Z';
export const WEEK_4_OPEN = '2027-01-26T17:00:00Z';

function pgBin() {
    const root = '/usr/lib/postgresql';
    const newest = fs.existsSync(root) ? fs.readdirSync(root).sort((a, b) => Number(b) - Number(a))[0] : null;
    if (!newest) throw new Error('PostgreSQL is needed: apt-get install postgresql');
    return path.join(root, newest, 'bin');
}

function fakeClockLib() {
    const lib = ['x86_64', 'aarch64'].map((a) => `/usr/lib/${a}-linux-gnu/faketime/libfaketimeMT.so.1`).find((f) => fs.existsSync(f));
    if (!lib) throw new Error('faketime is needed, so the tests can pick the date: apt-get install faketime');
    return lib;
}

/** Postgres refuses to run as root, so borrow the "postgres" account there. */
async function asWhom() {
    if (process.getuid() !== 0) return {};
    const [uid, gid] = await Promise.all(['-u', '-g'].map(async (f) => Number((await run('id', [f, 'postgres'])).stdout)));
    return { uid, gid };
}

/** Postgres on its own port, with a clock the tests can set. Database `base` holds the schema and seed. */
export async function startDatabase({ port, now = PRESEASON }) {
    await mustBeFree(port);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymcord-test-'));
    const who = await asWhom();
    const bin = pgBin();
    const clock = path.join(dir, 'clock');
    const setNow = (iso) => {
        fs.writeFileSync(clock + '.new', `${iso ? Math.round((new Date(iso) - Date.now()) / 1000) : 0}`.replace(/^(?!-)/, '+'));
        fs.renameSync(clock + '.new', clock);
    };
    setNow(now);
    fs.chmodSync(clock, 0o644);
    if (who.uid) fs.chownSync(dir, who.uid, who.gid);
    const data = path.join(dir, 'data');
    await run(path.join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8', '--no-sync'], who);
    const server = spawn(
        path.join(bin, 'postgres'),
        ['-D', data, '-p', String(port), '-k', dir, '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off', '-c', 'timezone=UTC', '-c', 'max_connections=200'],
        {
            ...who,
            env: { PATH: process.env.PATH, LD_PRELOAD: fakeClockLib(), FAKETIME_TIMESTAMP_FILE: clock, FAKETIME_NO_CACHE: '1', DONT_FAKE_MONOTONIC: '1', FAKETIME_DONT_FAKE_MONOTONIC: '1' },
            stdio: ['ignore', 'ignore', fs.openSync(path.join(dir, 'log'), 'w')]
        }
    );
    killOnExit(server);
    const url = (db) => `postgres://postgres@127.0.0.1:${port}/${db}`;
    const stop = async () => {
        if (server.exitCode === null) {
            const gone = new Promise((r) => server.once('exit', r));
            server.kill('SIGINT');
            await gone;
        }
        fs.rmSync(dir, { recursive: true, force: true });
    };
    try {
        await until(async () => {
            if (server.exitCode !== null) throw new Fatal(`Postgres stopped:\n${fs.readFileSync(path.join(dir, 'log'), 'utf8').slice(-2000)}`);
            await withClient(url('postgres'), (c) => c.query('select 1'));
        });
        await withClient(url('postgres'), (c) => c.query('create database base'));
        await withClient(url('base'), loadSchema);
    } catch (e) {
        await stop();
        throw e;
    }
    return { port, url, setNow, stop };
}

async function loadSchema(client) {
    const file = async (f) => {
        try {
            // A fresh session for each file, as the Supabase editor would give it.
            await client.query('reset all');
            await client.query(fs.readFileSync(f, 'utf8'));
        } catch (e) {
            throw new Error(`${path.basename(f)}: ${e.message}`);
        }
    };
    await file(path.join(DB_FILES, 'before.sql'));
    await client.query('set check_function_bodies = off');
    await client.query(fs.readFileSync(path.join(DB_FILES, 'schema.sql'), 'utf8'));
    await file(path.join(DB_FILES, 'seed.sql'));
    for (const f of newMigrations()) await file(path.join(MIGRATIONS, f));
}

/** Database changes made since schema.sql was saved. A new file in db/migrations is tested without any setup. */
export function newMigrations() {
    const have = new Set(fs.readFileSync(path.join(DB_FILES, 'already-in-schema.txt'), 'utf8').split(/\s+/));
    return fs
        .readdirSync(MIGRATIONS)
        .filter((f) => f.endsWith('.sql') && !/undo/i.test(f) && !have.has(f))
        .sort();
}

export async function withClient(connectionString, fn) {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
        return await fn(client);
    } finally {
        await client.end();
    }
}

class Fatal extends Error {}

/** If the run is cut short, don't leave its servers behind. */
function killOnExit(child) {
    const kill = () => child.kill('SIGKILL');
    process.once('exit', kill);
    child.once('exit', () => process.off('exit', kill));
}

async function mustBeFree(port) {
    await new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once('error', () => reject(new Error(`Port ${port} is in use. Is another test run still going?`)));
        probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
}

export async function until(check, ms = 20000) {
    const end = Date.now() + ms;
    for (;;) {
        try {
            return await check();
        } catch (e) {
            if (e instanceof Fatal || Date.now() > end) throw e;
            await new Promise((r) => setTimeout(r, 100));
        }
    }
}

async function postgrest() {
    const file = path.join(os.homedir(), '.cache', 'gymcord-tests', `postgrest-${POSTGREST.version}`);
    if (fs.existsSync(file)) return file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const name = `postgrest-${POSTGREST.version}-linux-static-x64.tar.xz`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postgrest-'));
    const archive = path.join(dir, name);
    await run('curl', ['-sSfL', '--retry', '3', '-o', archive, `https://github.com/PostgREST/postgrest/releases/download/${POSTGREST.version}/${name}`]);
    const sum = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    if (sum !== POSTGREST.sha256) throw new Error(`${name} isn't the file we expected (${sum})`);
    await run('tar', ['-xJf', archive, '-C', dir]);
    fs.copyFileSync(path.join(dir, 'postgrest'), file + '.new');
    fs.chmodSync(file + '.new', 0o755);
    fs.renameSync(file + '.new', file);
    fs.rmSync(dir, { recursive: true, force: true });
    return file;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json' };

/** The data API for one database. */
export async function startApi({ database, port }) {
    await mustBeFree(port);
    const api = spawn(await postgrest(), [], {
        env: {
            PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${database.port}/base`,
            PGRST_DB_SCHEMAS: 'public',
            PGRST_DB_ANON_ROLE: 'anon',
            PGRST_DB_MAX_ROWS: '1000',
            PGRST_JWT_SECRET: JWT_SECRET,
            PGRST_SERVER_HOST: '127.0.0.1',
            PGRST_SERVER_PORT: String(port),
            PGRST_LOG_LEVEL: 'crit'
        },
        stdio: 'ignore'
    });
    killOnExit(api);
    await until(async () => {
        const r = await fetch(`http://127.0.0.1:${port}/ncaa_teams?select=id&limit=1`);
        if (!r.ok) throw new Error(`The data API answered ${r.status}`);
    });
    return { port, stop: () => api.kill() };
}

/**
 * The built site and its data on one address, as the build expects (see
 * build.mjs). `apis` holds one data API per moment in the season; the browser
 * picks one with an x-moment header.
 */
export async function startSite({ apis, port, site }) {
    const json = (res, status, body) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
    };
    const server = http.createServer((req, res) => {
        const { pathname } = new URL(req.url, 'http://x');
        if (pathname.startsWith('/rest/v1/')) {
            const headers = { ...req.headers };
            // Logged out, the site sends its public key, which isn't a login here.
            if (!/^Bearer [^.]+\.[^.]+\.[^.]+$/.test(headers.authorization ?? '')) delete headers.authorization;
            const up = http.request({ host: '127.0.0.1', port: (apis[headers['x-moment']] ?? Object.values(apis)[0]).port, method: req.method, path: req.url.slice('/rest/v1'.length), headers }, (r) => {
                res.writeHead(r.statusCode, r.headers);
                r.pipe(res);
            });
            up.on('error', () => json(res, 502, {}));
            req.pipe(up);
        } else if (pathname === '/auth/v1/user') {
            const login = readLogin(req.headers.authorization);
            json(res, login ? 200 : 401, login ?? {});
        } else if (pathname === '/auth/v1/logout') {
            res.writeHead(204).end();
        } else if (pathname === '/functions/v1/membership') {
            json(res, 200, { answered: true });
        } else if (pathname === '/functions/v1/discord-league') {
            json(res, 200, {});
        } else if (pathname.startsWith('/auth/') || pathname.startsWith('/functions/')) {
            json(res, 404, {});
        } else {
            const name = pathname.replace(/^\/fantasy\//, '') || 'index.html';
            const file = path.join(site, path.normalize('/' + decodeURIComponent(name)));
            fs.readFile(file, (e, body) => {
                if (e) return res.writeHead(404).end();
                const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
                // Compressed like GitHub Pages does, so download sizes are realistic.
                const small = /text|json|svg/.test(type);
                res.writeHead(200, { 'content-type': type, ...(small && { 'content-encoding': 'gzip' }) });
                res.end(small ? gzipSync(body) : body);
            });
        }
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
    return {
        url: `http://localhost:${port}`,
        stop: async () => {
            server.closeAllConnections();
            await new Promise((r) => server.close(r));
        }
    };
}

const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** What the browser would hold after a Discord login. */
/** `since` is when they first logged in. A date far ahead keeps the What's new pop-up, which is for people who were here before it, out of the other tests. */
export function session(userId, name, since = '2099-01-01T00:00:00Z') {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', aud: 'authenticated', exp })}`;
    const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: `${userId}@example.test`, user_metadata: { full_name: name }, app_metadata: {}, created_at: since };
    return {
        access_token: `${body}.${createHmac('sha256', JWT_SECRET).update(body).digest('base64url')}`,
        refresh_token: 'none',
        token_type: 'bearer',
        expires_in: 86400,
        expires_at: exp,
        user
    };
}

function readLogin(authorization) {
    try {
        const claims = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString());
        return { id: claims.sub, aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: {} };
    } catch {
        return null;
    }
}
