import { Button, LinkSimpleIcon } from 'gymcord-design-system';
import type { League } from '../lib/api';
import { copyText, inviteLink } from '../lib/clipboard';
import { useToast } from './Toast';

/**
 * The league host's button on the Draft tab. It's the invite link: players in the league land on
 * their Draft tab, and everyone else joins first. Only the league host's page knows the code.
 */
export function ShareDraftLink({ league, primary = false }: { league: League; primary?: boolean }) {
    const toast = useToast();
    const code = league.joinCode;
    if (!code) return null;
    async function share() {
        const url = inviteLink(code!);
        // Phones and tablets have a share menu with their chats in it.
        if (window.matchMedia('(pointer: coarse)').matches && navigator.share) {
            try {
                await navigator.share({ title: league.name, url });
                return;
            } catch (e) {
                // They closed the share menu.
                if (e instanceof DOMException && e.name === 'AbortError') return;
            }
        }
        if (await copyText(url)) toast('Invite link copied', 'success');
        else toast(`Couldn't copy the link. Invite code: ${code}`, 'warning');
    }
    return (
        <Button variant={primary ? 'primary' : 'secondary'} icon={<LinkSimpleIcon size={18} />} onClick={share}>
            Invite link
        </Button>
    );
}
