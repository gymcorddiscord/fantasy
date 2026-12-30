/** Copies text and says whether it worked: browsers can refuse, or have no clipboard at all outside https. */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

export const inviteLink = (joinCode: string) => `${window.location.origin}${import.meta.env.BASE_URL}#/join/${joinCode}`;

/** Where anyone in Gymcord can watch a live draft. */
export const specLink = (code: string) => `${window.location.origin}${import.meta.env.BASE_URL}#/watch/${code}`;
