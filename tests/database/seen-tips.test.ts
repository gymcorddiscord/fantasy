import { beforeAll, expect, it } from 'vitest';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let me: Person, other: Person;
const mark = (who: Person | null, tips: string[] | null) => t.as(who, 'select mark_tips_seen($1)', [tips]);
const seen = (who: Person) => t.value('select seen_tips from profiles where id = $1', [who.id]);

beforeAll(async () => {
    me = await addPlayer(t.db, 'Me');
    other = await addPlayer(t.db, 'Other');
});

it('adds to your own list, each tip once', async () => {
    expect(await seen(me)).toEqual([]);
    await mark(me, ['lineup-menus', 'drafted:12', 'lineup-menus']);
    await mark(me, ['drafted:12', 'whats-new-beta:2026-12-formats-2']);
    expect(await seen(me)).toEqual(['drafted:12', 'lineup-menus', 'whats-new-beta:2026-12-formats-2']);
    expect(await seen(other)).toEqual([]);
});

it('keeps both when two devices save at the same moment', async () => {
    const sql = 'select mark_tips_seen($1)';
    await t.together([{ who: other, sql, params: [['draft-list-guide']] }, { who: other, sql, params: [['switcher-tour']] }]);
    expect(((await seen(other)) as string[]).sort()).toEqual(['draft-list-guide', 'switcher-tour']);
});

it('lets nobody else see or change it', async () => {
    expect(await t.as(other, 'select seen_tips from profiles where id = $1', [me.id])).toEqual([]);
    expect(await t.as(null, 'select seen_tips from profiles')).toEqual([]);
    await expect(mark(null, ['lineup-menus'])).rejects.toThrow(/permission denied/);
    // Not even your own, except by adding to it.
    await expect(t.as(me, `update profiles set seen_tips = '{}' where id = $1`, [me.id])).rejects.toThrow(/permission denied/);
});

it('skips what isn’t a tip, and never grows without end', async () => {
    const before = await seen(me);
    await mark(me, null);
    await mark(me, []);
    await mark(me, ['', 'Some text', 'x'.repeat(41), 'a:b:c', null as unknown as string]);
    expect(await seen(me)).toEqual(before);
    const batch = (from: number) => Array.from({ length: 700 }, (_, i) => `drafted:${from + i}`);
    await mark(me, batch(1000));
    await mark(me, batch(2000));
    const now = (await seen(me)) as string[];
    expect(now).toHaveLength(1000);
    expect(now).toContain('drafted:2699');
    expect(now).not.toContain('lineup-menus');
});
