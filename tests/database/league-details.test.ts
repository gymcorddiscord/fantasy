import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const SHEET = 'https://docs.google.com/spreadsheets/d/abc123/edit#gid=0';
let host: Person, league: any;

const save = (who: Person | null, patch: object, id = league.id) => t.as(who, 'select save_league_details($1, $2)', [id, JSON.stringify(patch)]);
const row = async (id = league.id) => (await t.db.query('select * from league_discord where league_id = $1', [id])).rows[0];
const channel = (id: number, who = host, test = false) => t.value('select discord_begin_channel($1, $2, $3)', [id, who.id, test]) as Promise<any>;

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query('delete from leagues');
    await t.db.query('delete from league_discord_posts');
    await t.db.query('delete from league_discord_channels');
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '1', posts_per_day = 60`);
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'previously_drafted', max_teams: 8 });
});

describe('what a host says about their league', () => {
    it('is saved without posting anything', async () => {
        await save(host, { pitch: ' Fun ', time_commitment: 'High', beginners: false, draft_link: SHEET, draft_at: '2026-12-30T17:00:00Z' });
        expect(await row()).toMatchObject({ status: 'closed', answered: true, pitch: 'Fun', time_commitment: 'High', beginners: false, draft_link: SHEET, post_message_id: null });
    });

    it('waits while the site is closed', async () => {
        const admin = await addPlayer(t.db, 'Admin', { admin: true });
        await t.as(admin, 'select set_site_closed(true)');
        await expect(save(host, { pitch: 'Fun' })).rejects.toThrow('closed for an update');
        await t.as(admin, 'select set_site_closed(false)');
        await save(host, { pitch: 'Fun' });
    });

    it('changes only what’s sent', async () => {
        await save(host, { pitch: 'Fun', time_commitment: 'Low' });
        await save(host, { draft_link: SHEET });
        expect(await row()).toMatchObject({ pitch: 'Fun', time_commitment: 'Low', draft_link: SHEET });
        await save(host, { draft_link: '' });
        expect(await row()).toMatchObject({ pitch: 'Fun', draft_link: null });
    });

    it('can only be changed by the host', async () => {
        const player = await addPlayer(t.db, 'Player');
        await addTeam(t.db, league, player);
        await expect(save(player, { pitch: 'Mine' })).rejects.toThrow('Only the league host');
        await expect(save(null, { pitch: 'Mine' })).rejects.toThrow('permission denied');
    });

    it('shows the sheet to people in the league, and nobody else', async () => {
        await save(host, { draft_link: SHEET });
        const player = await addPlayer(t.db, 'Player');
        const link = async (who: Person) => (await t.as(who, 'select draft_link from league_discord where league_id = $1', [league.id])).map((r: any) => r.draft_link);
        expect(await link(player)).toEqual([]);
        await addTeam(t.db, league, player);
        expect(await link(player)).toEqual([SHEET]);
    });

    it('takes only Google Sheets links, and only for a draft outside the site', async () => {
        for (const draft_link of ['https://example.com/x', 'javascript:alert(1)', 'https://docs.google.com.evil.com/spreadsheets/d/1', 'https://docs.google.com/spreadsheets/../forms/d/x', 'https://docs.google.com/spreadsheets/d/x/../../../forms', `${SHEET} x`]) await expect(save(host, { draft_link })).rejects.toThrow('Google Sheets link');
        const onSite = await addLeague(t.db, host, { draft_style: 'autodraft' });
        await expect(save(host, { draft_link: SHEET }, onSite.id)).rejects.toThrow('drafts on Gymcord Fantasy');
        await expect(save(host, { pitch: 'x'.repeat(501) })).rejects.toThrow('up to 500 characters');
    });

    it('takes a draft time before Week 1 locks', async () => {
        for (const draft_at of ['infinity', '9999-01-01', '2026-12-01T17:00:00Z']) await expect(save(host, { draft_at }), draft_at).rejects.toThrow('before Week 1 locks');
        await save(host, { draft_at: '' });
    });

    it('doesn’t get in the way of putting back a league from an older copy', async () => {
        await save(host, { pitch: 'Fun' });
        await t.db.query('select league_backups.take($1)', [league.id]);
        await t.db.query(`update league_backups.copies set data = jsonb_set(data, '{league_discord,0}', (data #> '{league_discord,0}') - 'answered' - 'already_drafted' - 'draft_link')`);
        await t.db.query('delete from leagues where id = $1', [league.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await row()).toMatchObject({ pitch: 'Fun', answered: null });
        await save(host, { time_commitment: 'Low' });
        expect(await row()).toMatchObject({ answered: true, already_drafted: null });
    });
});

describe('posting with it', () => {
    const post = (pitch: string) => t.value(`select discord_begin_post($1, $2, false, $3, 'Normal', true, 8, null)`, [league.id, host.id, pitch]);
    it('needs no description, and keeps the sheet', async () => {
        await save(host, { draft_link: SHEET });
        await post('');
        expect(await row()).toMatchObject({ pitch: '', answered: true, draft_link: SHEET });
    });

    it('is refused for a league that has drafted', async () => {
        await save(host, { already_drafted: true });
        await expect(post('Hi')).rejects.toThrow('already drafted');
    });
});

describe('a private channel without a post', () => {
    it('can be made for any league, by its host', async () => {
        expect((await channel(league.id)).league.id).toBe(league.id);
        await expect(channel(league.id, await addPlayer(t.db, 'Other'))).rejects.toThrow('Only the league host');
    });

    it('is limited to 5 new ones a day, and trying again doesn’t count', async () => {
        const ids = [league.id];
        for (let i = 0; i < 5; i++) ids.push((await addLeague(t.db, host, { draft_style: 'previously_drafted' })).id);
        for (const id of ids.slice(0, 5)) await channel(id);
        await expect(channel(ids[5])).rejects.toThrow('You can post to Discord 5 times in any 24 hours');
        await t.setNow('2026-12-28T17:05:00Z');
        await channel(ids[0]);
        await t.setNow('2026-12-29T17:10:00Z');
        await channel(ids[5]);
    });

    it('can’t be had again by deleting the league, or by saying it’s for the test site', async () => {
        const again = async (test: boolean) => {
            const { id } = await addLeague(t.db, host, { draft_style: 'previously_drafted' });
            await channel(id, host, test);
            await t.db.query('delete from leagues where id = $1', [id]);
        };
        for (const test of [false, true, false, true, false]) await again(test);
        for (const test of [false, true]) await expect(again(test)).rejects.toThrow('You can post to Discord 5 times in any 24 hours');
        await expect(t.as(host, 'select * from league_discord_channels')).rejects.toThrow('permission denied');
        await expect(t.as(host, 'delete from league_discord_channels')).rejects.toThrow('permission denied');
    });

    it('stops for everyone at 20 a day', async () => {
        await t.db.query(`insert into league_discord_channels (league_id, host_id, at) select -n, gen_random_uuid(), '2026-12-28T12:00:00Z' from generate_series(1, 20) n`);
        await expect(channel(league.id)).rejects.toThrow('taking a break');
        await t.setNow('2026-12-29T12:01:00Z');
        await channel(league.id);
    });
});

it('the undo file puts every function back as it was', async () => {
    const file = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8');
    const all = () => t.value(`select jsonb_object_agg(oid::regprocedure::text, pg_get_functiondef(oid)) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'`) as Promise<any>;
    const after = await all();
    await t.db.query(file('20270325_league_details_UNDO.sql'));
    const undone = await all();
    expect(Object.keys(after).filter((f) => !(f in undone))).toEqual(['save_league_details(bigint,jsonb,boolean)']);
    await t.db.query(file('20270325_league_details.sql'));
    expect(await all()).toEqual(after);
});
