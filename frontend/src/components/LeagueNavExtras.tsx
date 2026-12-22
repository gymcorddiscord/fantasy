import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnalyticsIcon, ClipboardTextIcon, GearIcon, InfoIcon, LinkSimpleIcon, LockIcon, PeopleIcon } from 'gymcord-design-system';

/**
 * The "More" tab at the end of the design system's league nav bar. It opens a
 * small menu: League info, Draft results (once an autodraft has run), League settings (league host only), Team settings,
 * the invite link, and the pages that sit outside a league (gymnast stats, and
 * Admin for admins), which have no other way in from here. The design system's tab list is fixed, and the
 * stable site builds from the same design system, so the gear is rendered into
 * its nav row from here rather than changing the shared header.
 */
export function LeagueNavExtras({
    active,
    isHost,
    onInfo,
    onDraftResults,
    onLeagueSettings,
    onTeamSettings,
    onCopyInvite,
    onGymnastStats,
    onAdmin
}: {
    active: boolean;
    isHost: boolean;
    onInfo: () => void;
    /** Left out until the league's autodraft has run. */
    onDraftResults?: () => void;
    onLeagueSettings: () => void;
    /** Left out for a host who isn't playing. */
    onTeamSettings?: () => void;
    onCopyInvite?: () => void;
    onGymnastStats: () => void;
    onAdmin?: () => void;
}) {
    const [row, setRow] = useState<HTMLElement | null>(null);
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let raf = 0;
        const find = () => {
            const el = document.querySelector<HTMLElement>('.gds-m3-navbar__row');
            if (el) setRow(el);
            else raf = requestAnimationFrame(find);
        };
        find();
        return () => cancelAnimationFrame(raf);
    }, []);

    useEffect(() => {
        if (!open) return;
        const place = () => {
            const r = btnRef.current?.getBoundingClientRect();
            if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
        };
        place();
        const onDoc = (e: MouseEvent) => {
            const t = e.target as Node;
            if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpen(false);
        };
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
            document.removeEventListener('mousedown', onDoc);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    if (!row) return null;
    const pick = (fn: () => void) => () => {
        setOpen(false);
        fn();
    };

    return (
        <>
            {createPortal(
                <button
                    ref={btnRef}
                    type="button"
                    className={`gds-m3-tab nav-gear${active || open ? ' gds-m3-tab--active' : ''}`}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onClick={() => setOpen((o) => !o)}
                >
                    <span className="gds-m3-tab__indicator" aria-hidden="true" />
                    <span className="gds-m3-tab__icon" aria-hidden="true">
                        <GearIcon size={20} className="gds-m3-tab__icon-bold" />
                        <GearIcon size={20} className="gds-m3-tab__icon-fill" />
                    </span>
                    <span className="gds-m3-tab__label">More</span>
                </button>,
                row
            )}
            {open &&
                pos &&
                createPortal(
                    <div ref={menuRef} className="gds-dropdown__menu nav-gear-menu" role="menu" style={{ top: pos.top, right: pos.right }}>
                        <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onInfo)}>
                            <InfoIcon size={18} /> League info
                        </button>
                        {onDraftResults && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onDraftResults)}>
                                <ClipboardTextIcon size={18} /> Draft results
                            </button>
                        )}
                        {isHost && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onLeagueSettings)}>
                                <GearIcon size={18} /> League settings
                            </button>
                        )}
                        {onTeamSettings && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onTeamSettings)}>
                                <PeopleIcon size={18} /> Team settings
                            </button>
                        )}
                        {onCopyInvite && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onCopyInvite)}>
                                <LinkSimpleIcon size={18} /> Copy invite link
                            </button>
                        )}
                        <button type="button" role="menuitem" className="gds-dropdown__item nav-gear-menu__sep" onClick={pick(onGymnastStats)}>
                            <AnalyticsIcon size={18} /> Gymnast stats
                        </button>
                        {onAdmin && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onAdmin)}>
                                <LockIcon size={18} /> Admin
                            </button>
                        )}
                    </div>,
                    document.body
                )}
        </>
    );
}
