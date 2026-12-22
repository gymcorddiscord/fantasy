/**
 * Support for running from a phone's home screen: knowing whether we are,
 * offering Android's own install prompt, and picking up new versions, since
 * the full-screen app has no reload button.
 */
interface InstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let installPrompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setInstallPrompt(next: InstallPromptEvent | null) {
    installPrompt = next;
    listeners.forEach((l) => l());
}

/** True when opened from the home screen icon rather than in a browser tab. */
export function isInstalled(): boolean {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export const canPromptInstall = () => installPrompt !== null;
export function onInstallPromptChange(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** Opens the browser's own "Install" prompt. Each prompt can only be used once. */
export async function promptInstall(): Promise<boolean> {
    const event = installPrompt;
    if (!event) return false;
    setInstallPrompt(null);
    await event.prompt();
    return (await event.userChoice).outcome === 'accepted';
}

const STALE_AFTER_MS = 30 * 60 * 1000;
// Pages where a reload could interrupt a draft or lose something half typed.
const KEEP_OPEN = /^#\/(live-draft|leagues\/\d+\/draft(\/|\?|$)|join|admin)/;

function safeToReload(): boolean {
    if (!navigator.onLine || KEEP_OPEN.test(window.location.hash)) return false;
    if (document.querySelector('[role="dialog"], dialog[open]')) return false;
    return !document.activeElement?.matches('input, textarea, select');
}

/** Call once at startup, before React mounts. */
export function startHomeScreenSupport() {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault(); // we offer it on the Add to your phone page instead
        setInstallPrompt(e as InstallPromptEvent);
    });
    window.addEventListener('appinstalled', () => setInstallPrompt(null));

    if (!isInstalled()) return;
    let hiddenAt: number | null = null;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            hiddenAt = Date.now();
            return;
        }
        const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
        hiddenAt = null;
        if (away >= STALE_AFTER_MS && safeToReload()) window.location.reload();
    });
}
