import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoonIcon, SunIcon } from 'gymcord-design-system';
import type { User } from '../lib/api';
import type { Theme } from '../lib/theme';

interface AccountMenuProps {
    user: User;
    theme: Theme;
    onThemeChange: (theme: Theme) => void;
    /** Admins only. */
    onAdmin?: () => void;
    /** People who can type in scores and aren't admins. */
    onScores?: () => void;
    onLogOut: () => void;
}

/** Phosphor's bold "user" icon, the set the design system draws from. It isn't exported there. */
function PersonIcon() {
    return (
        <svg width="26" height="26" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
            <path d="M234.38,210a123.36,123.36,0,0,0-60.78-53.23,76,76,0,1,0-91.2,0A123.36,123.36,0,0,0,21.62,210a12,12,0,1,0,20.77,12c18.12-31.32,50.12-50,85.61-50s67.49,18.69,85.61,50a12,12,0,0,0,20.77-12ZM76,96a52,52,0,1,1,52,52A52.06,52.06,0,0,1,76,96Z" />
        </svg>
    );
}

/** Falls back to the person icon when there's no photo, or it's gone (Discord drops old ones when people change theirs). */
function ProfilePhoto({ url }: { url: string | null }) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    if (!url || failedUrl === url) return <PersonIcon />;
    return (
        <img className="account-menu__photo" src={url} alt="" width={32} height={32} referrerPolicy="no-referrer" onError={() => setFailedUrl(url)} />
    );
}

/** The profile button and its menu, on every page once someone is signed in. Dark mode lives here too. */
export function AccountMenu({ user, theme, onThemeChange, onAdmin, onScores, onLogOut }: AccountMenuProps) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDoc = (e: MouseEvent) => {
            if (!ref.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setOpen(false);
            buttonRef.current?.focus();
        };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const pick = (fn: () => void) => () => {
        setOpen(false);
        fn();
    };
    const dark = theme === 'dark';

    return (
        <div className="gds-dropdown account-menu" ref={ref}>
            <button
                ref={buttonRef}
                type="button"
                className="gds-app-header__account"
                aria-label="Account"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
            >
                <ProfilePhoto url={user.photoUrl} />
            </button>
            {open && (
                <div className="gds-dropdown__menu gds-app-header__account-menu" role="menu">
                    <div className="app-header-account-name">{user.displayName}</div>
                    {/* Stays open, so people see the change and can switch straight back. */}
                    <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={dark}
                        className="gds-dropdown__item account-menu__theme"
                        onClick={() => onThemeChange(dark ? 'light' : 'dark')}
                    >
                        {dark ? <MoonIcon size={18} /> : <SunIcon size={18} />}
                        Dark mode
                        <span className="account-menu__switch" aria-hidden="true" />
                    </button>
                    {onAdmin && (
                        <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onAdmin)}>
                            Admin
                        </button>
                    )}
                    {onScores && (
                        <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onScores)}>
                            Type in scores
                        </button>
                    )}
                    <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onLogOut)}>
                        Log out
                    </button>
                </div>
            )}
        </div>
    );
}

/**
 * The same menu inside the design system's league header. That header's own
 * account menu only has "Log out" and can't be extended, and the live site
 * shares it, so index.css hides it and this one is rendered in its place.
 */
export function LeagueAccountMenu(props: AccountMenuProps) {
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    useEffect(() => {
        let raf = 0;
        const find = () => {
            const el = document.querySelector<HTMLElement>('.gds-app-header__actions');
            if (el) setSlot(el);
            else raf = requestAnimationFrame(find);
        };
        find();
        return () => cancelAnimationFrame(raf);
    }, []);
    return slot ? createPortal(<AccountMenu {...props} />, slot) : null;
}
