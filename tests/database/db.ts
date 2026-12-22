import pg from 'pg';
import { afterAll, beforeAll, inject } from 'vitest';

export interface Person {
    id: string;
    name: string;
}

/** A private copy of the database for one test file, and ways to use it as the site would. */
export function useDatabase() {
    const { port } = inject('database');
    const name = `t_${process.pid}_${Date.now()}`;
    const url = (db: string) => `postgres://postgres@127.0.0.1:${port}/${db}`;
    let admin: pg.Client;

    beforeAll(async () => {
        const root = new pg.Client(url('postgres'));
        await root.connect();
        await root.query(`create database ${name} template base`);
        await root.end();
        admin = new pg.Client(url(name));
        await admin.connect();
    });
    afterAll(() => admin?.end());

    const t = {
        /** Full access, for setting things up and looking at results. */
        get db() {
            return admin;
        },
        /** One value from a query with full access. */
        async value(sql: string, params: unknown[] = []) {
            const { rows } = await admin.query(sql, params);
            return rows.length ? Object.values(rows[0])[0] : undefined;
        },
        /** Runs a query with exactly the rights a browser has. Null is someone logged out. */
        async as(who: Person | null, sql: string, params: unknown[] = [], { testSite = false } = {}) {
            await admin.query('begin');
            try {
                await admin.query(`select set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)`, [
                    who ? JSON.stringify({ sub: who.id, role: 'authenticated' }) : '',
                    JSON.stringify(testSite ? { 'x-gymcord-site': 'test' } : {})
                ]);
                await admin.query(`set local role ${who ? 'authenticated' : 'anon'}`);
                const result = await admin.query(sql, params);
                await admin.query('commit');
                return result.rows;
            } catch (e) {
                await admin.query('rollback');
                throw e;
            }
        },
        /** Several people doing something at the same moment, each on their own connection. Says how each one ended. */
        async together(tries: { who: Person; sql: string; params?: unknown[] }[]) {
            const clients = await Promise.all(
                tries.map(async ({ who }) => {
                    const c = new pg.Client(url(name));
                    await c.connect();
                    await c.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: who.id, role: 'authenticated' })]);
                    await c.query('set role authenticated');
                    return c;
                })
            );
            const results = await Promise.allSettled(tries.map(({ sql, params }, i) => clients[i].query(sql, params)));
            await Promise.all(clients.map((c) => c.end()));
            return results;
        },
        /** Sets the database's date and time. It keeps ticking from there. */
        async setNow(iso: string) {
            await fetch(`http://127.0.0.1:${port + 1}/${encodeURIComponent(iso)}`);
        }
    };
    return t;
}
