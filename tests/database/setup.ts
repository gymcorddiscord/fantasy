import type { TestProject } from 'vitest/node';
import { startDatabase, WEEK_4_OPEN } from '../lib/stack.mjs';

declare module 'vitest' {
    export interface ProvidedContext {
        database: { port: number };
    }
}

let current: Awaited<ReturnType<typeof startDatabase>>;

export default async function setup(project: TestProject) {
    current = await startDatabase({ port: 5561, now: WEEK_4_OPEN });
    project.provide('database', { port: current.port });
    // Tests run in other processes, so they set the clock through the database port + 1.
    const { createServer } = await import('node:http');
    const clock = createServer((req, res) => {
        current.setNow(decodeURIComponent(req.url!.slice(1)));
        res.end();
    });
    await new Promise<void>((r) => clock.listen(current.port + 1, '127.0.0.1', r));
    return async () => {
        clock.close();
        await current.stop();
    };
}
