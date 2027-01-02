// Posts a league in the server's fantasy channel and looks after its private channel.
// The browser calls this with the signed-in person's token:
//   { action: 'post', leagueId, pitch, timeCommitment, beginners, maxTeams,
//     channel, draftAt }                                                    league host only. channel: false means no private
//                                                                           channel. draftAt is for drafts outside the site.
//   { action: 'remove', leagueId }                                            league host or the site owner
//   { action: 'sync', leagueId }                                              anyone signed in, after joining or leaving
//   { action: 'channel', leagueId }                                           league host only: a private channel without a post. A slow draft needs one
//   { action: 'turns' }                                                       every minute while a slow draft has news: mention whoever is up
//   { action: 'rounds' }                                                      every minute while a live draft has news: post the rounds that finished. Mentions nobody
//   { action: 'tidy' }                                                        on a schedule: take down posts for leagues that have drafted, say who joined, pin missing rules
//   { action: 'remind_drafts' }                                               on a schedule: drafts about to start. The database says which ones, and when
//   { action: 'spots_left' }                                                  on a schedule: leagues with open spots minutes before their draft
//   { action: 'remind_lineups' }                                              on Thursday evenings: remind everyone to set lineups. The database says if it's time
//   { action: 'check' }                                                       anyone: is the bot set up right?
// Posts from the test site go to #fantasy-test with no ping. The live site's channel is in the discord_settings table.
// 'sync' only copies what the database says, so calling it extra times changes nothing.

import { announcement, channelName, draftReminder, fullMessage, hurryMessage, joinedMessages, lineupReminder, roundMessages, rulesMessage, spotsMessage, turnMessage, RULES_LINE, type DraftReminder, type HurryNote, type LeagueState, type LineupReminder, type RoundsState, type TurnState } from './message.ts';
import { checkSetup, findEmoji, findLineupRole, findPlace, NO_NAME_EMOJI, REMINDER_EMOJI, type Place } from './server.ts';

export interface Config {
    supabaseUrl: string;
    serviceKey: string;
    botToken: string;
    /** Only needed if the test channel can't be found by name. */
    testChannelId?: string | null;
    siteUrl: string;
    discordApi?: string;
    /** Lets a timed job's work go on after its answer is sent. */
    goOn?: (work: Promise<unknown>) => void;
    /** How long a timed job may hold up its answer, in milliseconds. */
    answerWithin?: number;
}

const VIEW = 1n << 10n, SEND = 1n << 11n, EMBED = 1n << 14n, HISTORY = 1n << 16n;
const MEMBER_ACCESS = String(VIEW | SEND | HISTORY);
const BOT_ACCESS = String(VIEW | SEND | HISTORY | EMBED);

/** Safe to show to the person who pressed the button. */
class Problem extends Error {
    constructor(message: string, public status = 400) {
        super(message);
    }
}
class DiscordError extends Error {
    constructor(public status: number, public code: number, where: string, public details = '') {
        super(`Discord ${status} (${code}) on ${where}`);
    }
}

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-gymcord-site',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

export function makeHandler(cfg: Config) {
    const api = cfg.discordApi ?? 'https://discord.com/api/v10';

    async function discord(method: string, path: string, body?: unknown): Promise<any> {
        for (let attempt = 0; ; attempt++) {
            const r = await fetch(api + path, {
                method,
                headers: { Authorization: `Bot ${cfg.botToken}`, 'User-Agent': 'DiscordBot (https://gymcorddiscord.github.io, 1.0)', ...(body ? { 'Content-Type': 'application/json' } : {}) },
                body: body ? JSON.stringify(body) : undefined
            });
            if (r.status === 429 && attempt < 3) {
                const wait = Number((await r.json().catch(() => ({}))).retry_after ?? 1);
                if (wait <= 10) {
                    await new Promise((ok) => setTimeout(ok, wait * 1000 + 50));
                    continue;
                }
            }
            if (!r.ok) {
                const problem = await r.json().catch(() => ({}));
                throw new DiscordError(r.status, problem.code ?? 0, `${method} ${path.replace(/\d{6,}/g, ':id')}`, JSON.stringify(problem.errors ?? ''));
            }
            return r.status === 204 ? null : r.json();
        }
    }
    /** Already deleted by a person counts as deleted. */
    const gone = (e: unknown) => e instanceof DiscordError && e.status === 404;

    async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
        const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${name}`, {
            method: 'POST',
            headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(args)
        });
        const text = await r.text();
        const data = text ? JSON.parse(text) : null;
        // 23514 is what the database functions raise for things the host can fix.
        if (!r.ok) throw data?.code === '23514' && !/violates check/.test(data.message) ? new Problem(data.message) : new Error(`${name}: ${text}`);
        return data;
    }

    async function signedIn(req: Request): Promise<string> {
        const auth = req.headers.get('authorization') ?? '';
        const r = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, { headers: { apikey: cfg.serviceKey, Authorization: auth } });
        const user = r.ok ? await r.json() : null;
        if (!user?.id) throw new Problem('Log in first', 401);
        return user.id;
    }

    const site = (s: LeagueState) => `${cfg.siteUrl}${s.discord.test ? 'beta/' : ''}`;
    const joinUrl = (s: LeagueState) => `${site(s)}#/join/${s.league.join_code}`;
    const leagueUrl = (s: LeagueState) => `${site(s)}#/league/${s.league.id}`;
    const roleFor = (s: LeagueState) => (s.discord.test ? null : s.live_role_id);
    const save = (league: number, patch: Record<string, unknown>, newPost = false) => rpc('discord_save', { p_league: league, p_patch: patch, p_new_post: newPost });

    let botId: string | null = null;
    let place: Place | null = null;
    const where = async () => (place ??= await findPlace(discord, cfg.testChannelId));

    /** Makes the league's private channel. Only the bot can see it until people are let in. */
    async function makeChannel(s: LeagueState, posting: boolean): Promise<string> {
        const { guildId, categoryId } = await where();
        if (!categoryId) {
            place = null; // look again next time
            throw new Problem("The bot can't find the Fantasy Leagues 4/4 category on Discord. Ask a Gymcord admin to let it in there.");
        }
        botId ??= (await discord('GET', '/users/@me')).id as string;
        const channel = await discord('POST', `/guilds/${guildId}/channels`, {
            name: channelName(s.league.name, s.league.id),
            type: 0,
            parent_id: categoryId,
            permission_overwrites: [
                { id: guildId, type: 0, allow: '0', deny: String(VIEW) },
                { id: botId, type: 1, allow: BOT_ACCESS, deny: '0' }
            ]
        }).catch((e) => {
            // 30013: the server has 500 channels. The other one: the category has 50.
            const full = e instanceof DiscordError && (e.code === 30013 || /MAX_CHANNELS/.test(e.details));
            place = null; // in case the category was replaced: look again next time
            throw full
                ? new Problem(s.slow
                    ? 'Discord has no room for another league channel right now, and a slow draft needs one. Ask a Gymcord admin to clear out old ones.'
                    : `Discord has no room for another league channel right now${posting && !s.discord.post_message_id ? ", so your league wasn't posted" : ''}. Leave out the private channel, or ask a Gymcord admin to clear out old ones.`)
                : e;
        });
        // Saved right away, so a later failure can't leave a second channel behind.
        await save(s.league.id, { channel_id: channel.id, guild_id: guildId, given_access: [], announced: [], rules_message_id: null, rules_text: null });
        s.discord.channel_id = channel.id;
        s.discord.given_access = [];
        s.discord.announced = [];
        s.discord.rules_message_id = null;
        s.discord.rules_text = null;
        await syncRules(s, true);
        return channel.id;
    }

    /** Keeps one pinned message with the league's rules in its channel. A problem here never stops the rest: the next run tries again. */
    async function syncRules(s: LeagueState, isNew = false): Promise<void> {
        const channel = s.discord.channel_id;
        if (!channel) return;
        const message = rulesMessage(s, leagueUrl(s));
        const text = JSON.stringify(message);
        if (s.discord.rules_message_id && s.discord.rules_text === text) return;
        try {
            let id = s.discord.rules_message_id ?? null;
            if (!id && !isNew) {
                // Channels from before rules were pinned: the bot's rules are the very first message. It reads no others.
                botId ??= (await discord('GET', '/users/@me')).id as string;
                const [first] = await discord('GET', `/channels/${channel}/messages?after=0&limit=1`);
                if (first?.author?.id === botId && first.content?.includes(RULES_LINE)) id = first.id;
            }
            if (id) {
                await discord('PATCH', `/channels/${channel}/messages/${id}`, message).catch((e) => {
                    if (!gone(e)) throw e;
                    id = null; // someone deleted it
                });
            }
            id ??= (await discord('POST', `/channels/${channel}/messages`, message)).id as string;
            s.discord.rules_message_id = id;
            await save(s.league.id, { rules_message_id: id });
            await discord('PUT', `/channels/${channel}/messages/pins/${id}`);
            // Saved last, so a pin that failed is tried again.
            await save(s.league.id, { rules_text: text });
            s.discord.rules_text = text;
        } catch (e) {
            if (e instanceof DiscordError && e.code === 10003) {
                // Someone deleted the channel. Forget it, so the scheduled run stops trying.
                await save(s.league.id, { channel_id: null, given_access: [], announced: [], rules_message_id: null, rules_text: null });
                s.discord.channel_id = null;
                return;
            }
            console.warn(`League ${s.league.id}: couldn't pin the rules.`, String(e));
        }
    }

    /** Lets in everyone who is in the league, and takes out people the bot let in who have left. No roles involved. */
    async function syncPeople(s: LeagueState): Promise<void> {
        const channel = s.discord.channel_id;
        if (!channel) return;
        // Null is from before the bot kept track: everyone who was let in back then has been welcomed.
        const told = new Set(s.discord.announced ?? s.discord.given_access);
        // A channel that just opened: the people who were in the league already get one welcome together.
        const opening = !s.discord.given_access.length;
        const has = new Set(s.discord.given_access);
        const should = new Set(s.people);
        const added: string[] = [];
        for (const id of should) {
            if (has.has(id)) continue;
            try {
                await discord('PUT', `/channels/${channel}/permissions/${id}`, { type: 1, allow: MEMBER_ACCESS, deny: '0' });
                has.add(id);
                added.push(id);
            } catch (e) {
                if (gone(e) && (e as DiscordError).code === 10003) {
                    // Someone deleted the channel. Forget it; the next post makes a new one.
                    await save(s.league.id, { channel_id: null, given_access: [], announced: [], rules_message_id: null, rules_text: null });
                    s.discord.channel_id = null;
                    return;
                }
                // Most likely not in the server yet. Tried again on the next run.
                console.warn(`League ${s.league.id}: couldn't let someone in.`, String(e));
            }
        }
        for (const id of [...has]) {
            if (should.has(id)) continue;
            try {
                await discord('DELETE', `/channels/${channel}/permissions/${id}`);
                has.delete(id);
            } catch (e) {
                if (gone(e)) has.delete(id);
                else console.warn(`League ${s.league.id}: couldn't take someone out.`, String(e));
            }
        }
        for (const id of [...told]) if (!has.has(id)) told.delete(id); // someone who comes back is news again
        if (opening) added.forEach((id) => told.add(id));
        await save(s.league.id, { given_access: [...has], announced: [...told] });
        if (opening) {
            // One message, so people get a ping that leads them to the channel.
            if (added.length) {
                await discord('POST', `/channels/${channel}/messages`, {
                    content: `Welcome ${added.map((id) => `<@${id}>`).join(' ')}!`,
                    allowed_mentions: { parse: [], users: added.slice(0, 100) }
                }).catch((e) => console.warn(String(e)));
            }
        } else if ([...has].some((id) => !told.has(id))) await announceTeams(s, channel, has, told);
    }

    /** Says who joined, once they've named their team or had 10 minutes to do it. Until then they can use the channel, but the bot keeps quiet about them. */
    async function announceTeams(s: LeagueState, channel: string, has: Set<string>, told: Set<string>): Promise<void> {
        try {
            const named: { discord_id: string; team: string | null }[] = (await rpc('discord_new_names', { p_league: s.league.id })) ?? [];
            const news = named.filter((n) => has.has(n.discord_id) && !told.has(n.discord_id));
            // A missing emoji never holds up the message: it goes out without it.
            const emoji = news.some((n) => !n.team) ? await where().then((p) => findEmoji(discord, p.guildId, NO_NAME_EMOJI)).catch((e) => (console.warn("Couldn't look up the emoji.", String(e)), null)) : null;
            for (const message of joinedMessages(news, emoji)) {
                const ids = message.allowed_mentions.users;
                // Saved first, and only undone when Discord surely didn't post it, so nobody is announced twice.
                await save(s.league.id, { announced: [...told, ...ids] });
                await discord('POST', `/channels/${channel}/messages`, message).catch(async (e) => {
                    if (e instanceof DiscordError && e.code === 10003) {
                        // Someone deleted the channel. Forget it, so the scheduled run stops trying.
                        await save(s.league.id, { channel_id: null, given_access: [], announced: [], rules_message_id: null, rules_text: null });
                        s.discord.channel_id = null;
                    } else if (e instanceof DiscordError && (e.status >= 500 || e.status === 429)) await save(s.league.id, { announced: [...told] }); // the schedule tries again
                    throw e;
                });
                ids.forEach((id) => told.add(id));
            }
        } catch (e) {
            console.warn(`League ${s.league.id}: couldn't say who joined.`, String(e));
        }
    }

    /** The "spots left" message: posted, kept right or deleted. A problem here never stops the rest, and the schedule tries again. */
    async function syncSpots(s: LeagueState, wanted: boolean): Promise<void> {
        const { post_channel_id: c, spots_message_id: id, spots_for: at } = s.discord;
        try {
            if (wanted && at) {
                const message = spotsMessage(s, joinUrl(s));
                if (id) await discord('PATCH', `/channels/${c}/messages/${id}`, message).catch((e) => { if (!gone(e)) throw e; }); // deleted by a person: it stays deleted
                else {
                    // If a try got through but its answer was lost, Discord drops the repeat.
                    const sent = await discord('POST', `/channels/${c}/messages`, { ...message, nonce: `s${s.league.id}-${Date.parse(at) / 1000}`, enforce_nonce: true });
                    await rpc('spots_left_saved', { p_league: s.league.id, p_message: sent.id });
                    s.discord.spots_message_id = sent.id;
                }
            } else if (id) {
                await discord('DELETE', `/channels/${c}/messages/${id}`).catch((e) => { if (!gone(e)) throw e; });
                await rpc('spots_left_saved', { p_league: s.league.id, p_message: null });
                s.discord.spots_message_id = null;
            }
        } catch (e) {
            console.warn(`League ${s.league.id}: couldn't update its spots left message.`, String(e));
        }
    }

    async function takeDown(s: LeagueState): Promise<void> {
        await syncSpots(s, false);
        const { post_channel_id: c, post_message_id: m } = s.discord;
        if (m) await discord('DELETE', `/channels/${c}/messages/${m}`).catch((e) => { if (!gone(e)) throw e; });
        await save(s.league.id, { status: 'closed', post_message_id: null });
        s.discord.post_message_id = null;
    }

    /** Keeps the spots count right, and takes the post down when the league is full or has drafted. */
    async function syncPost(s: LeagueState): Promise<void> {
        const { post_channel_id: c, post_message_id: m } = s.discord;
        if (!m) return syncSpots(s, false);
        if (s.draft_over) return takeDown(s);
        if (s.teams >= s.league.max_teams) {
            const message = fullMessage(s);
            await takeDown(s);
            // The host hears about it in the league's channel, once for each post that filled up. A problem here never brings the post back.
            if (s.discord.channel_id && s.host_discord_id) await discord('POST', `/channels/${s.discord.channel_id}/messages`, message).catch((e) => console.warn(`League ${s.league.id}: couldn't say it's full.`, String(e)));
            return;
        }
        try {
            await discord('PATCH', `/channels/${c}/messages/${m}`, { ...announcement(s, joinUrl(s), roleFor(s)), allowed_mentions: { parse: [] } });
        } catch (e) {
            if (!gone(e)) throw e;
            await save(s.league.id, { status: 'closed', post_message_id: null });
            return syncSpots(s, false);
        }
        await syncSpots(s, true);
    }

    async function post(user: string, test: boolean, b: any): Promise<unknown> {
        const s: LeagueState = await rpc('discord_begin_post', {
            p_league: b.leagueId, p_user: user, p_test: test, p_pitch: String(b.pitch ?? ''),
            p_time: ['Low', 'Normal', 'High'].includes(b.timeCommitment) ? b.timeCommitment : 'Normal',
            p_beginners: b.beginners === true, p_max_teams: Number.isInteger(b.maxTeams) ? b.maxTeams : null,
            p_draft_at: Number.isNaN(Date.parse(b.draftAt)) ? null : new Date(b.draftAt).toISOString()
        });
        try {
            if (!s.host_discord_id) throw new Problem('Log in with Discord to post a league');
            if (!s.discord.post_message_id) {
                await discord('GET', `/guilds/${(await where()).guildId}/members/${s.host_discord_id}`).catch((e) => {
                    throw gone(e) ? new Problem('Join the Gymcord server on Discord first, then try again') : e;
                });
            }
            // A slow draft always has a channel: it's where people are told it's their turn.
            if (!s.discord.channel_id && (b.channel !== false || s.slow)) await makeChannel(s, true);
            await syncPeople(s);
            await syncRules(s);
            if (s.discord.post_message_id) {
                await syncPost(s);
            } else {
                const { guildId, testChannelId } = await where();
                const channel = s.discord.test ? testChannelId : s.live_channel_id;
                const message = await discord('POST', `/channels/${channel}/messages`, announcement(s, joinUrl(s), roleFor(s)));
                await save(s.league.id, { status: 'open', post_channel_id: channel, post_message_id: message.id, guild_id: guildId }, true);
            }
        } finally {
            await save(s.league.id, { busy: false });
        }
        return { ok: true };
    }

    /** A private channel for a league that isn't posted. */
    async function openChannel(user: string, test: boolean, leagueId: number): Promise<void> {
        const s: LeagueState = await rpc('discord_begin_channel', { p_league: leagueId, p_user: user, p_test: test });
        try {
            if (!s.discord.channel_id) await makeChannel(s, false);
            await syncPeople(s);
            await syncRules(s);
        } finally {
            await save(leagueId, { busy: false });
        }
    }

    async function tellTurn(league: number): Promise<void> {
        const t: TurnState | null = await rpc('slow_draft_next_message', { p_league: league });
        if (!t) return;
        try {
            await discord('POST', `/channels/${t.channel_id}/messages`, turnMessage(t, `${cfg.siteUrl}${t.test ? 'beta/' : ''}#/league/${league}/draft`));
        } catch (e) {
            await rpc('slow_draft_not_said', { p_league: league, p_message: t });
            // Someone deleted the channel. The host can make a new one from the Draft tab.
            if (e instanceof DiscordError && e.code === 10003) await save(league, { channel_id: null, given_access: [], announced: [], rules_message_id: null, rules_text: null });
            throw e;
        }
    }

    /** Says what's new in every slow draft that has news. The database marks each message as said before it's sent, so nobody is pinged twice. */
    async function tellTurns(): Promise<void> {
        const due: { league_id: number }[] = (await rpc('slow_draft_turns_due', {})) ?? [];
        for (const { league_id } of due.slice(0, 20)) {
            // One league's trouble never holds up another's.
            await tellTurn(league_id).catch((e) => console.warn(`League ${league_id}: couldn't say whose turn it is.`, String(e)));
        }
        for (const h of ((await rpc('slow_drafts_hurry_claim', {})) ?? []) as HurryNote[]) {
            await discord('POST', `/channels/${h.channel_id}/messages`, hurryMessage(h, `${cfg.siteUrl}${h.test ? 'beta/' : ''}#/league/${h.league_id}`))
                .catch((e) => console.warn(`League ${h.league_id}: couldn't tell the host that time is running out.`, String(e)));
        }
    }

    /** Posts the rounds that finished in live drafts whose host wants that. The database marks them as posted before they're sent. */
    async function tellRounds(): Promise<void> {
        const due: { league_id: number }[] = (await rpc('live_draft_rounds_due', {})) ?? [];
        // Side by side, so one league's trouble never holds up another's.
        await Promise.all(due.slice(0, 20).map(({ league_id }) => tellRound(league_id).catch((e) => console.warn(`League ${league_id}: couldn't post its draft picks.`, String(e)))));
    }

    async function tellRound(league: number): Promise<void> {
        const r: RoundsState | null = await rpc('live_draft_rounds_claim', { p_league: league });
        if (!r) return;
        let sent: number | null = null;
        try {
            for (const { sent: upTo, ...message } of roundMessages(r, `${cfg.siteUrl}${r.test ? 'beta/' : ''}#/league/${league}/draft`)) {
                await discord('POST', `/channels/${r.channel_id}/messages`, message);
                sent = upTo;
            }
        } catch (e) {
            // Tried again in a minute, without the rounds that are already up.
            await rpc('live_draft_rounds_not_said', { p_league: league, p_message: r, p_sent: sent });
            // Someone deleted the channel. Forget it, so the schedule stops trying.
            if (e instanceof DiscordError && e.code === 10003) await save(league, { channel_id: null, given_access: [], announced: [], rules_message_id: null, rules_text: null });
            throw e;
        }
        await rpc('live_draft_rounds_said', { p_league: league, p_n: r.n });
    }

    async function sync(leagueId: number, removePost = false): Promise<void> {
        // A second person joining at the same moment waits for the first run, so nobody is missed.
        for (let attempt = 0; attempt < 8; attempt++) {
            const s: LeagueState | null = await rpc('discord_begin_sync', { p_league: leagueId });
            if (s) {
                try {
                    if (removePost) await takeDown(s);
                    await syncPeople(s);
                    await syncRules(s);
                    await syncPost(s);
                } finally {
                    await save(leagueId, { busy: false });
                }
                return;
            }
            const d = (await rpc('discord_league_state', { p_league: leagueId }))?.discord;
            if (!d?.busy_since) return; // never posted
            await new Promise((ok) => setTimeout(ok, 700));
        }
        if (removePost) throw new Problem('Still working on the last change. Try again in a minute.');
    }

    /** Reminds a league's channel that its draft is about to start. The database hands each one out once, so extra calls do nothing. */
    async function remindDrafts(): Promise<void> {
        const due: DraftReminder[] = (await rpc('draft_reminders_claim', {})) ?? [];
        const guild = due.find((r) => r.draft_at)?.guild_id;
        // A missing emoji never holds up a reminder: it goes out without it.
        const emoji = guild ? await findEmoji(discord, guild, REMINDER_EMOJI).catch((e) => (console.warn("Couldn't look up the reminder's emoji.", String(e)), null)) : null;
        // One league's trouble never holds up another's. A reminder that didn't go out is handed out again 2 minutes later.
        await Promise.all(
            due.map(async (r) => {
                const messages = `/channels/${r.channel_id}/messages`;
                try {
                    if (r.old_message_id) {
                        await discord('DELETE', `${messages}/${r.old_message_id}`).catch((e) => {
                            if (gone(e)) return;
                            if (!r.draft_at) throw e; // tried again in a minute
                            console.warn(`League ${r.league_id}: couldn't delete an old draft reminder.`, String(e));
                        });
                    }
                    if (!r.draft_at) return await rpc('draft_reminder_gone', { p_league: r.league_id, p_message: r.old_message_id });
                    const sent = await discord('POST', messages, draftReminder(r, `${cfg.siteUrl}${r.test ? 'beta/' : ''}#/league/${r.league_id}`, emoji));
                    await rpc('draft_reminder_sent', { p_league: r.league_id, p_draft: r.draft_at, p_message: sent.id });
                } catch (e) {
                    console.error(`League ${r.league_id}: couldn't post or delete its draft reminder.`, String(e));
                }
            })
        );
    }

    async function spotsLeft(): Promise<void> {
        for (const id of (await rpc('spots_left_claim', {})) ?? []) await sync(id).catch((e) => console.warn(`League ${id}: couldn't update its posts.`, String(e)));
    }

    /** The weekly reminder in the fantasy channel. The database hands each week out once, so extra calls do nothing. */
    async function remindLineups(): Promise<void> {
        const r: LineupReminder | null = await rpc('lineup_reminder_claim', {});
        if (!r) return;
        try {
            const channel = r.test ? (await where()).testChannelId : r.channel_id;
            // A missing role or a slow answer never holds up the reminder: it goes out without the mention.
            const role = await Promise.race([
                where().then((p) => findLineupRole(discord, p.guildId)).catch((e) => (console.warn("Couldn't look up the reminder's role.", String(e)), null)),
                new Promise<null>((ok) => setTimeout(ok, 5000, null))
            ]);
            await discord('POST', `/channels/${channel}/messages`, lineupReminder(r, `${cfg.siteUrl}${r.test ? 'beta/' : ''}`, role?.id ?? null));
        } catch (e) {
            console.error(`Couldn't post the Week ${r.week} lineup reminder.`, String(e));
            if (!r.test) await rpc('lineup_reminder_not_sent', { p_season: r.season, p_week: r.week });
            throw e;
        }
        // Tried again if it fails, because a week that isn't marked as sent goes out a second time.
        const sent = () => rpc('lineup_reminder_sent', { p_season: r.season, p_week: r.week });
        if (!r.test) await sent().catch(sent).catch(sent);
    }

    async function clearOverdue(): Promise<void> {
        for (const id of (await rpc('discord_overdue', {})) ?? []) await sync(id).catch((e) => console.warn(`League ${id}: couldn't tidy up.`, String(e)));
    }

    /** Channels with no pinned rules yet, with rules in older words, or whose draft has ended since they were written. The database says which, a few at a time. */
    async function pinMissingRules(): Promise<void> {
        for (const id of (await rpc('pinned_rules_due', {})) ?? []) await sync(id).catch((e) => console.warn(`League ${id}: couldn't update its channel.`, String(e)));
    }

    // The health check needs no login, so repeat calls share one answer instead of asking Discord every time.
    let checked: { at: number; result: ReturnType<typeof checkSetup> } | null = null;
    const check = () => {
        if (!checked || Date.now() - checked.at > 60_000) checked = { at: Date.now(), result: liveChannel().then((id) => checkSetup(discord, cfg.testChannelId, id)) };
        return checked.result;
    };
    async function liveChannel(): Promise<string | null> {
        const r = await fetch(`${cfg.supabaseUrl}/rest/v1/discord_settings?select=live_channel_id`, { headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` } });
        if (!r.ok) throw new Error(`discord_settings: ${await r.text()}`);
        return (await r.json())[0]?.live_channel_id ?? null;
    }

    /** What the database's timed jobs ask for. They wait 5 seconds for an answer, and after that count the job as failed. */
    const timed: Record<string, () => Promise<void>> = {
        tidy: async () => {
            await clearOverdue();
            await pinMissingRules();
        },
        remind_drafts: remindDrafts,
        spots_left: spotsLeft,
        turns: tellTurns,
        rounds: tellRounds,
        remind_lineups: remindLineups
    };

    return async (req: Request): Promise<Response> => {
        const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
        if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
        if (req.method !== 'POST') return answer({ error: 'Not found' }, 404);
        try {
            const b = await req.json().catch(() => ({}));
            if (b.action === 'check') return answer(await check());
            if (Object.hasOwn(timed, b.action)) {
                const work = timed[b.action]();
                // Whatever isn't done by then goes on after the answer.
                cfg.goOn?.(work.catch((e) => console.error(`${b.action}:`, e)));
                let timer: ReturnType<typeof setTimeout> | undefined;
                await Promise.race([work, ...(cfg.goOn ? [new Promise((ok) => (timer = setTimeout(ok, cfg.answerWithin ?? 3000)))] : [])]).finally(() => clearTimeout(timer));
                return answer({ ok: true });
            }
            const user = await signedIn(req);
            if (!Number.isInteger(b.leagueId)) throw new Problem('Which league?');
            let result: unknown = { ok: true };
            if (b.action === 'post') result = await post(user, req.headers.get('x-gymcord-site') === 'test', b);
            else if (b.action === 'channel') await openChannel(user, req.headers.get('x-gymcord-site') === 'test', b.leagueId);
            else if (b.action === 'remove') {
                const s = await rpc('discord_league_state', { p_league: b.leagueId });
                if (!s || (s.league.commissioner_id !== user && (await rpc('is_site_owner', { p_user: user })) !== true)) throw new Problem('Only the league host can take the post down', 403);
                await sync(b.leagueId, true);
            } else if (b.action === 'sync') await sync(b.leagueId);
            else throw new Problem('Unknown action');
            await clearOverdue().catch((e) => console.warn(String(e)));
            return answer(result);
        } catch (e) {
            if (e instanceof Problem) return answer({ error: e.message }, e.status);
            console.error(e);
            if (e instanceof DiscordError && e.code === 50013) return answer({ error: "The bot doesn't have permission to do that on Discord. Ask a Gymcord admin to check its role." }, 502);
            return answer({ error: "Couldn't reach Discord. Try again in a minute." }, 502);
        }
    };
}
