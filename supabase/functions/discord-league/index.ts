import { makeHandler } from './handler.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const need = (k: string) => {
    const v = Deno.env.get(k);
    if (!v) throw new Error(`Set the ${k} secret`);
    return v;
};

Deno.serve(
    makeHandler({
        supabaseUrl: need('SUPABASE_URL'),
        serviceKey: need('SUPABASE_SERVICE_ROLE_KEY'),
        botToken: need('DISCORD_BOT_TOKEN'),
        // Leave this unset while testing: then every post goes to the test channel and pings nobody.
        postChannelId: Deno.env.get('DISCORD_FANTASY_CHANNEL_ID') ?? null,
        pingRoleId: Deno.env.get('DISCORD_FANTASY_ROLE_ID') ?? null,
        siteUrl: 'https://gymcorddiscord.github.io/gymcord-fantasy-web-app/'
    })
);
