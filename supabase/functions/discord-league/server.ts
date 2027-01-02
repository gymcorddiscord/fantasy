// Finds the server, the test channel and the league category by name, so nobody has to copy ids around.

export interface Place {
    guildId: string;
    testChannelId: string;
    categoryId: string | null;
}

type Discord = (method: string, path: string, body?: unknown) => Promise<any>;

// Channel names can have emoji and dividers in them, like "💫｜fantasy-test". Only the words count.
const words = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const TEXT = [0, 5]; // text and announcement channels
// New league channels go in this category and nowhere else. The total can change ("4/5"), its own number can't ("3/4").
const CATEGORY = /^fantasy leagues 4 \d+$/;
const wordsAndNumbers = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export async function findPlace(discord: Discord, testChannelId: string | null = null): Promise<Place> {
    const servers = await discord('GET', '/users/@me/guilds');
    // The bot belongs in one server. Anything else needs a person to look.
    if (servers.length !== 1) throw new Error(`The bot is in ${servers.length} servers, not 1`);
    const guildId = servers[0].id;
    const channels: any[] = await discord('GET', `/guilds/${guildId}/channels`);
    const test = channels.filter((c) => (testChannelId ? c.id === testChannelId : TEXT.includes(c.type) && words(c.name) === 'fantasy test'));
    if (test.length !== 1) {
        const near = channels.filter((c) => /fantasy|test/i.test(words(c.name))).map((c) => `${c.name} (type ${c.type}, ${c.id})`);
        throw new Error(`Found ${test.length} channels named fantasy-test, not 1. Out of ${channels.length}, close ones: ${near.join('; ') || 'none'}`);
    }
    const category = channels.filter((c) => c.type === 4 && CATEGORY.test(wordsAndNumbers(c.name)));
    if (category.length !== 1) console.warn(`Found ${category.length} categories named Fantasy Leagues 4. Categories: ${channels.filter((c) => c.type === 4).map((c) => c.name).join('; ')}`);
    return { guildId, testChannelId: test[0].id, categoryId: category.length === 1 ? category[0].id : null };
}

/** The server emoji in draft reminders. */
export const REMINDER_EMOJI = 'livvy';
/** The one for a player who hasn't named their team. */
export const NO_NAME_EMOJI = 'anyastare';

/** One of the server's own emoji, written the way Discord shows it. Null if there's none by that name, or it's switched off. */
export async function findEmoji(discord: Discord, guildId: string, name: string): Promise<string | null> {
    const all: any[] = await discord('GET', `/guilds/${guildId}/emojis`);
    const e = all.find((x) => x.name?.toLowerCase() === name && x.available !== false);
    return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : null;
}

/** The role the weekly lineup reminder mentions. Null if there isn't exactly one by that name. */
export async function findLineupRole(discord: Discord, guildId: string): Promise<{ id: string; mentionable: boolean } | null> {
    const found = ((await discord('GET', `/guilds/${guildId}/roles`)) as any[]).filter((r) => r.id !== guildId && words(r.name) === 'lineup reminders');
    return found.length === 1 ? found[0] : null;
}

const NEEDED: [string, bigint][] = [
    ['View Channels', 1n << 10n],
    ['Send Messages', 1n << 11n],
    ['Embed Links', 1n << 14n],
    ['Read Message History', 1n << 16n],
    ['Manage Channels', 1n << 4n],
    ['Manage Roles', 1n << 28n],
    ['Pin Messages', 1n << 51n]
];
const ADMIN = 1n << 3n;
const MENTION_ANY_ROLE = 1n << 17n;

/** A yes/no health check. Gives away no names or ids. */
export async function checkSetup(discord: Discord, testChannelId: string | null = null, liveChannelId: string | null = null) {
    const place = await findPlace(discord, testChannelId);
    const me = await discord('GET', '/users/@me');
    const member = await discord('GET', `/guilds/${place.guildId}/members/${me.id}`);
    const roles: any[] = await discord('GET', `/guilds/${place.guildId}/roles`);
    const mine = new Set([place.guildId, ...member.roles]);
    const server = roles.filter((r) => mine.has(r.id)).reduce((p, r) => p | BigInt(r.permissions), 0n);
    const inside = async (channelId: string) => {
        if (server & ADMIN) return server;
        const over: any[] = (await discord('GET', `/channels/${channelId}`)).permission_overwrites ?? [];
        let p = server;
        const apply = (list: any[]) => {
            p &= ~list.reduce((d, o) => d | BigInt(o.deny), 0n);
            p |= list.reduce((a, o) => a | BigInt(o.allow), 0n);
        };
        apply(over.filter((o) => o.id === place.guildId));
        apply(over.filter((o) => o.id !== place.guildId && mine.has(o.id)));
        apply(over.filter((o) => o.id === me.id));
        return p;
    };
    const lineupRole = await findLineupRole(discord, place.guildId);
    const missing = (p: bigint, need = NEEDED) => (p & ADMIN ? [] : need.filter(([, bit]) => !(p & bit)).map(([name]) => name));
    return {
        categoryFound: place.categoryId !== null,
        reminderEmojiFound: (await findEmoji(discord, place.guildId, REMINDER_EMOJI).catch(() => null)) !== null,
        noNameEmojiFound: (await findEmoji(discord, place.guildId, NO_NAME_EMOJI).catch(() => null)) !== null,
        missingInServer: missing(server),
        missingInTestChannel: missing(await inside(place.testChannelId).catch(() => 0n), NEEDED.slice(0, 4)),
        lineupRoleFound: lineupRole !== null,
        canMentionLineupRole: lineupRole !== null && (lineupRole.mentionable || (liveChannelId !== null && ((await inside(liveChannelId).catch(() => 0n)) & (ADMIN | MENTION_ANY_ROLE)) !== 0n)),
        // Null: the live site has no channel set.
        missingInLiveChannel: liveChannelId ? missing(await inside(liveChannelId).catch(() => 0n), NEEDED.slice(0, 4)) : null,
        missingInCategory: place.categoryId ? missing(await inside(place.categoryId).catch(() => 0n)) : null
    };
}
