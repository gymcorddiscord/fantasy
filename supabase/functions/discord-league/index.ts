import { makeHandler } from './handler.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };
/** Supabase's: lets work go on after the answer is sent. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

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
        siteUrl: 'https://gymcorddiscord.github.io/fantasy/',
        goOn: (work) => EdgeRuntime.waitUntil(work)
    })
);
