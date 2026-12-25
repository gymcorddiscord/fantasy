import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const NOW = '2026-12-28T17:00:00Z';
let host: Person, league: any;

/** What the bot asks the database before it posts. The database decides whether it may. */
const begin = (who: Person, { id = league.id, test = false, pitch = 'Come play', maxTeams = 8, draftAt = null as string | null } = {}) =>
    t.value(`select discord_begin_post($1, $2, $3, $4, 'Normal', true, $5, $6)`, [id, who.id, test, pitch, maxTeams, draftAt]) as Promise<any>;
/** The bot saying the post is up. */
const posted = (id = league.id) =>
    t.value(`select discord_save($1, '{"status": "open", "post_channel_id": "1", "post_message_id": "2", "busy": false}', true)`, [id]);
const overdue = async () => (await t.db.query('select discord_overdue()::int as id')).rows.map((r) => r.id);
const newLeague = (settings = {}) => addLeague(t.db, host, { draft_style: 'previously_drafted', ...settings });

beforeEach(async () => {
    await t.setNow(NOW);
    await t.db.query('delete from leagues');
    await t.db.query('delete from league_discord_posts');
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '1', posts_per_day = 60`);
    host = await addPlayer(t.db, 'Host');
    league = await newLeague();
});

describe('announcing a league on Discord', () => {
    it('works for the host only', async () => {
        const player = await addPlayer(t.db, 'Player');
        await addTeam(t.db, league, player);
        await expect(begin(player)).rejects.toThrow('Only the league host');
        expect((await begin(host)).teams).toBe(2);
    });

    it('browsers can’t skip the bot, or see or change where it posts', async () => {
        for (const who of [host, null]) {
            await expect(t.as(who, `select discord_begin_post($1, $2, false, 'Hi', 'Normal', true, 8)`, [league.id, host.id])).rejects.toThrow('permission denied');
            await expect(t.as(who, 'select discord_league_state($1)', [league.id])).rejects.toThrow('permission denied');
            await expect(t.as(who, 'select * from discord_settings')).rejects.toThrow('permission denied');
            await expect(t.as(who, 'update discord_settings set live_on = false')).rejects.toThrow('permission denied');
        }
    });

    it('each site has its own off switch', async () => {
        await t.db.query('update discord_settings set live_on = false');
        await expect(begin(host)).rejects.toThrow('switched off');
        expect((await t.as(host, 'select discord_posting_on(false) as live, discord_posting_on(true) as test'))[0]).toEqual({ live: false, test: true });
        await begin(host, { test: true });
        await t.db.query('update discord_settings set live_on = true, live_channel_id = null');
        await expect(begin(host)).rejects.toThrow('switched off');
    });

    it('allows 5 posts in 24 hours per host, and says how long to wait', async () => {
        for (let i = 0; i < 5; i++) {
            await t.setNow(`2026-12-28T1${i + 2}:00:00Z`);
            const { id } = await newLeague();
            await begin(host, { id });
            await posted(id);
        }
        await t.setNow('2026-12-28T17:00:30Z');
        await expect(begin(host)).rejects.toThrow('You can post to Discord 5 times in any 24 hours, and you\'ve reached that limit. You can post again in about 19 hours.');
        await t.setNow('2026-12-29T11:15:30Z');
        await expect(begin(host)).rejects.toThrow('again in about 45 minutes.');
        await t.setNow('2026-12-29T12:01:00Z');
        await begin(host);
    });

    it('the site owner has no limit, and doesn’t use up everyone’s total', async () => {
        const owner = await addPlayer(t.db, 'Owner', { admin: true });
        await t.db.query('delete from site_owner');
        await t.db.query('insert into site_owner (user_id) values ($1)', [owner.id]);
        await t.db.query('update discord_settings set posts_per_day = 1');
        for (let i = 0; i < 25; i++) {
            const { id } = await addLeague(t.db, owner, { draft_style: 'previously_drafted' });
            await begin(owner, { id });
            await posted(id);
        }
        await begin(host);
    });

    it('stops everyone at the daily total', async () => {
        await t.db.query('update discord_settings set posts_per_day = 1');
        await begin(host);
        await posted();
        const other = await addPlayer(t.db, 'Other');
        const { id } = await addLeague(t.db, other, { draft_style: 'previously_drafted' });
        await expect(begin(other, { id })).rejects.toThrow('posting is paused');
    });

    it('needs a pitch, open spots and a draft time before Week 1 locks', async () => {
        await expect(begin(host, { pitch: '  ' })).rejects.toThrow('Write a pitch');
        await expect(begin(host, { pitch: 'x'.repeat(501) })).rejects.toThrow('Write a pitch');
        await addTeam(t.db, league, await addPlayer(t.db));
        await expect(begin(host, { maxTeams: 2 })).rejects.toThrow('already has 2 teams');
        await expect(begin(host, { draftAt: '2026-12-28T16:00:00Z' })).rejects.toThrow('hasn\'t passed');
        await expect(begin(host, { draftAt: '2027-01-09T16:00:00Z' })).rejects.toThrow('before Week 1 locks');
        const { id } = await newLeague({ draft_style: 'autodraft' });
        await expect(begin(host, { id })).rejects.toThrow('Set a draft time');
    });

    it('comes down at the draft time, or when Week 1 locks without one', async () => {
        await begin(host, { draftAt: '2026-12-30T17:00:00Z' });
        await posted();
        const noTime = await newLeague();
        await begin(host, { id: noTime.id });
        await posted(noTime.id);
        const onSite = await newLeague({ draft_style: 'autodraft', autodraft_start_at: '2027-01-02T17:00:00Z' });
        await begin(host, { id: onSite.id });
        await posted(onSite.id);
        expect(await overdue()).toEqual([]);
        await t.setNow('2026-12-30T17:00:05Z');
        expect(await overdue()).toEqual([league.id]);
        await t.setNow('2027-01-02T17:00:05Z');
        expect((await overdue()).sort()).toEqual([league.id, onSite.id].sort());
        await t.setNow('2027-01-08T14:00:05Z');
        expect(await overdue()).toHaveLength(3);
    });
});
