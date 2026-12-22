// Asks Discord whether people are in the Gymcord server, and saves the answer.
//   { action: 'me' }     the signed-in person, after login
//   { action: 'sweep' }  anyone who hasn't been checked for a while. Run on a schedule. Open to
//                        anyone because it only does work that is due, and gives nothing away.
// Only a clear answer is saved. If Discord or the bot is down, what we knew before stays.

export interface Config {
    supabaseUrl: string;
    serviceKey: string;
    botToken: string;
    guildId: string;
    discordApi?: string;
    timeoutMs?: number;
}

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-gymcord-site',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const UNKNOWN_MEMBER = 10007;

export function makeHandler(cfg: Config) {
    const api = cfg.discordApi ?? 'https://discord.com/api/v10';
    const timeout = cfg.timeoutMs ?? 3000;

    async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
        const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${name}`, {
            method: 'POST',
            headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(args)
        });
        const text = await r.text();
        if (!r.ok) throw new Error(`${name}: ${text}`);
        return text ? JSON.parse(text) : null;
    }

    async function signedIn(req: Request): Promise<string | null> {
        const auth = req.headers.get('authorization') ?? '';
        const r = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, { headers: { apikey: cfg.serviceKey, Authorization: auth } });
        return r.ok ? ((await r.json()).id ?? null) : null;
    }

    /** true or false only when Discord clearly says so. null: no answer. */
    async function inServer(discordId: string): Promise<boolean | null> {
        try {
            const r = await fetch(`${api}/guilds/${cfg.guildId}/members/${discordId}`, {
                headers: { Authorization: `Bot ${cfg.botToken}`, 'User-Agent': 'DiscordBot (https://gymcorddiscord.github.io, 1.0)' },
                signal: AbortSignal.timeout(timeout)
            });
            const body = await r.json().catch(() => null);
            if (r.ok && body?.user?.id === discordId) return true;
            // A 404 can also mean the bot was removed from the server, which has a different code.
            if (r.status === 404 && body?.code === UNKNOWN_MEMBER) return false;
            console.error(`Discord gave no clear answer: ${r.status} (${body?.code ?? 'no code'})`);
        } catch (e) {
            console.error('Discord did not answer', String(e));
        }
        return null;
    }

    async function check(p: { user_id: string; discord_id: string }): Promise<boolean> {
        const member = await inServer(p.discord_id);
        if (member !== null) await rpc('membership_save', { p_user: p.user_id, p_is_member: member });
        return member !== null;
    }

    return async (req: Request): Promise<Response> => {
        const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
        if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
        if (req.method !== 'POST') return answer({ error: 'Not found' }, 404);
        try {
            const { action } = await req.json().catch(() => ({}));
            if (action === 'me') {
                const user = await signedIn(req);
                if (!user) return answer({ error: 'Log in first' }, 401);
                const [person] = await rpc('membership_claim', { p_user: user });
                // Nobody to check: asked a moment ago, or checks are off. The saved answer stands.
                return answer({ answered: person ? await check(person) : true });
            }
            if (action === 'sweep') {
                for (const person of await rpc('membership_claim', {})) {
                    // Discord is down or wants us to slow down. The rest are picked up by a later run.
                    if (!(await check(person))) break;
                }
                return answer({ ok: true });
            }
            return answer({ error: 'Unknown action' }, 400);
        } catch (e) {
            console.error(e);
            return answer({ error: "Couldn't check. Try again in a minute." }, 502);
        }
    };
}
