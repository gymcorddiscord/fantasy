import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let member: Person, admin: Person, stranger: Person;
const list = async (who: Person | null) => (await t.as(who, 'select injury_list() as l'))[0].l;
const save = (who: Person, id: number, status: string, note: string | null) => t.as(who, 'select admin_set_injury($1, $2, $3)', [id, status, note]);
const file = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8'));

beforeAll(async () => {
    await t.setNow('2027-01-27T17:00:00Z');
    member = await addPlayer(t.db, 'Member');
    admin = await addPlayer(t.db, 'Admin', { admin: true });
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
    await t.db.query(`update gymnasts set injury_status = 'healthy', injury_note = null, injury_changed_at = null`);
});

it('is for members only', async () => {
    await expect(list(null)).rejects.toThrow('permission denied');
    expect(await list(stranger)).toBeNull();
    expect(await list(member)).toMatchObject({ dates: {} });
});

it('an injury added by hand is on it right away, with the day it was added', async () => {
    await save(admin, 11, 'long_term', 'Torn Achilles');
    expect(await list(member)).toEqual({ updated: '2027-01-27', dates: { 11: '2027-01-27' } });
    await expect(save(member, 12, 'long_term', 'Not true')).rejects.toThrow('Admins only');
});

it('saving without a change keeps the date, and a change moves it', async () => {
    await t.setNow('2027-01-29T17:00:00Z');
    await save(admin, 11, 'long_term', ' Torn Achilles ');
    expect((await list(member)).dates).toEqual({ 11: '2027-01-27' });
    await save(admin, 11, 'long_term', 'Torn left Achilles');
    expect((await list(member)).dates).toEqual({ 11: '2027-01-29' });
});

it('uses the newest report that still counts, and shares nothing else from the reports', async () => {
    await t.db.query(`update gymnasts set injury_status = 'short_term', injury_note = 'Boot' where id = 12`);
    await t.db.query(`insert into gymnast_injury_reports (gymnast_id, source, timeline, notes, reported_on, cleared_at) values
        (12, 'college_gym_news', 'unknown', 'Boot', '2027-01-05', null), (12, 'community_sheet', 'unknown', 'secret words', '2027-01-20', now())`);
    const l = await list(member);
    expect(l.dates[12]).toBe('2027-01-05');
    expect(JSON.stringify(l)).not.toContain('secret');
    expect(await t.as(member, 'select * from gymnast_injury_reports')).toEqual([]);
});

it('a private reason looks like no reason, and healthy people and people who left aren’t on it', async () => {
    await save(admin, 13, 'short_term', '');
    expect((await list(member)).dates).toHaveProperty('13');
    await t.db.query('insert into injury_reason_hidden (gymnast_id) values (13)');
    expect((await list(member)).dates).toHaveProperty('13');
    expect(JSON.stringify(await list(member))).not.toMatch(/hidden|reason/);
    await save(admin, 11, 'healthy', null);
    await t.db.query('update gymnasts set active = false where id = 12');
    expect(Object.keys((await list(member)).dates)).toEqual(['13']);
});

it('can be undone, and put back', async () => {
    await file('20270504_injury_page_UNDO.sql');
    await save(admin, 13, 'healthy', null);
    await save(admin, 14, 'short_term', 'Sling');
    expect(await t.value('select injury_note from gymnasts where id = 14')).toBe('Sling');
    await expect(list(member)).rejects.toThrow('does not exist');
    await file('20270504_injury_page.sql');
    // Added by hand before the page was there: the day the site noticed.
    expect((await list(member)).dates).toEqual({ 14: '2027-01-29' });
});
