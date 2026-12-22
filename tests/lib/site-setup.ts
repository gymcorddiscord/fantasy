import fs from 'node:fs';
import path from 'node:path';
import { PORTS } from './ports.mjs';
import { PRESEASON, startApi, startDatabase, startSite, WEEK_4_OPEN } from './stack.mjs';

/** Starts both sites once for the whole run. */
export default async function setup() {
    const sites = path.join(import.meta.dirname, '../.sites');
    if (!fs.existsSync(path.join(sites, 'beta/index.html'))) throw new Error('Build the site first: npm run build');
    const stops: (() => unknown)[] = [];
    const stopAll = async () => {
        for (const stop of stops.reverse()) await stop();
    };
    try {
        const open = async (moment: 'preseason' | 'season', now: string) => {
            const database = await startDatabase({ port: PORTS.database[moment], now });
            stops.push(database.stop);
            const api = await startApi({ database, port: PORTS.api[moment] });
            stops.push(api.stop);
            return api;
        };
        const [preseason, season] = await Promise.all([open('preseason', PRESEASON), open('season', WEEK_4_OPEN)]);
        for (const site of ['beta', 'live'] as const) {
            stops.push((await startSite({ apis: { preseason, season }, port: PORTS[site], site: path.join(sites, site) })).stop);
        }
    } catch (e) {
        await stopAll();
        throw e;
    }
    return stopAll;
}
