import { supabase } from './supabase';

/** Someone who is logged in but isn't in the Gymcord Discord server. */
export interface Outsider {
    displayName: string;
}

interface Access {
    mode: 'off' | 'watch' | 'on';
    out: boolean;
    checked: boolean;
    due: boolean;
}

/** Any problem here counts as "let them in": a fault on our side must never lock a player out. */
async function fetchAccess(): Promise<Access | null> {
    const { data, error } = await supabase.rpc('my_access');
    return error ? null : (data as Access);
}

const WAIT_MS = 5000;
let asking: Promise<boolean> | null = null;

/** Has the bot look the person up on Discord. True if Discord answered. Calls made at the same time share one answer. */
function askDiscord(): Promise<boolean> {
    asking ??= Promise.race([
        supabase.functions.invoke('membership', { body: { action: 'me' } }).then(({ data, error }) => !error && data?.answered === true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), WAIT_MS))
    ])
        .catch(() => false)
        .finally(() => {
            asking = null;
        });
    return asking;
}

/** Is this person logged in but not in the server? */
export async function isKeptOut(): Promise<boolean> {
    let access = await fetchAccess();
    if (!access || access.mode === 'off') return false;
    if (access.due) {
        const asked = askDiscord();
        // Members we already know come straight in, and the new answer counts next time.
        if (access.mode === 'on' && (access.out || !access.checked)) {
            await asked;
            access = await fetchAccess();
        }
    }
    return access?.out === true;
}
