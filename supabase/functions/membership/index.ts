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
        // The Gymcord server. Fixed on purpose: if the bot were ever moved to another server,
        // looking the server up would make every player look like a stranger.
        guildId: '928259879167213619'
    })
);
