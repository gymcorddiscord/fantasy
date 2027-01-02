import { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarIcon, ChevronDownIcon, DiscordIcon, DownloadSimpleIcon, GearIcon, InfoIcon, LinkSimpleIcon, LockIcon, ShareFatIcon } from 'gymcord-design-system';
import type { LeagueMembership } from '../lib/api';
import { usePostOption } from '../lib/discord';
import { MORE_MENU } from '../lib/firstRun';
import { lazyPage, PageErrorBoundary } from '../lib/lazyPage';
import { now } from '../lib/season';
import { DraftIcon } from './DraftIcons';
import { DOTS_BOLD, LineupIcon } from './LineupIcons';

const DraftCalendarChoices = lazyPage<'DraftCalendarChoices', { membership: LeagueMembership; onDone: () => void }>(() => import('./DraftCalendarChoices'), 'DraftCalendarChoices');
/** This close to the draft, a calendar entry has nothing left to remind you of. */
const TOO_CLOSE_MS = 10 * 60_000;

// Phosphor "DotsThree", which the design system doesn't have: bold (LineupIcons.tsx), and filled for when the tab is open.
const DOTS_FILL =
    'M224,80H32A16,16,0,0,0,16,96v64a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V96A16,16,0,0,0,224,80ZM60,140a12,12,0,1,1,12-12A12,12,0,0,1,60,140Zm68,0a12,12,0,1,1,12-12A12,12,0,0,1,128,140Zm68,0a12,12,0,1,1,12-12A12,12,0,0,1,196,140Z';

/**
 * The "More" tab at the end of the design system's league nav bar. It opens a
 * small menu: League info, Add draft to calendar (until the draft), Draft results (once an autodraft has run), Share team stats, Download roster, the league's link, Post to Gymcord (while it has room and hasn't drafted) and the spec link (all league host only), Team settings,
 * then under a line League settings (league host only) and Admin for admins. Gymnast stats is linked in the footer
 * instead (Footer.tsx). The design system's tab list is fixed, and the
 * stable site builds from the same design system, so this tab is rendered into
 * its nav row from here rather than changing the shared header.
 */
export function LeagueNavExtras({
    active,
    isHost,
    full,
    justDrafted,
    undrafted,
    onInfo,
    onDraftResults,
    onLeagueSettings,
    onTeamSettings,
    onShare,
    onDownloadRoster,
    onCopyInvite,
    hosting,
    onPost,
    onSpecLink,
    onAdmin
}: {
    active: boolean;
    isHost: boolean;
    /** Every spot is taken, so the league's link no longer invites anyone. */
    full: boolean;
    /** The site drafted this league not long ago. */
    justDrafted: boolean;
    /** Your team here, while the league's draft on the site is still ahead. */
    undrafted?: LeagueMembership;
    onInfo: () => void;
    /** Left out until the league's autodraft has run. */
    onDraftResults?: () => void;
    onLeagueSettings: () => void;
    /** Left out for a host who isn't playing. */
    onTeamSettings?: () => void;
    /** Left out until there's a team to share. */
    onShare?: () => void;
    /** Left out along with onShare. */
    onDownloadRoster?: () => void;
    onCopyInvite?: () => void;
    /** Your place in this league, if you host it. */
    hosting?: LeagueMembership;
    /** Opens the league's Discord post. */
    onPost: () => void;
    /** Only for the league's host, until a live or slow draft is over. */
    onSpecLink?: () => void;
    onAdmin?: () => void;
}) {
    const [row, setRow] = useState<HTMLElement | null>(null);
    const [open, setOpen] = useState(false);
    const [calendars, setCalendars] = useState(false);
    const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const post = usePostOption(hosting, now(), open);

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
        const onShow = (e: Event) => setOpen((e as CustomEvent<boolean>).detail);
        window.addEventListener(MORE_MENU, onShow);
        return () => window.removeEventListener(MORE_MENU, onShow);
    }, []);

    useEffect(() => {
        if (!open) return setCalendars(false);
        const place = () => {
            const r = btnRef.current?.getBoundingClientRect();
            if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
        };
        place();
        const onDoc = (e: MouseEvent) => {
            const t = e.target as Element;
            // A tip that points into the menu closes it when it's done.
            if (t.closest('.tour')) return;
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

    useEffect(() => {
        if (open && undrafted) DraftCalendarChoices.preload();
    }, [open, undrafted]);

    if (!row) return null;
    const pick = (fn: () => void) => () => {
        setOpen(false);
        fn();
    };

    const draftAt = undrafted?.league.autodraftStartAt;
    const canPlan = !!draftAt && new Date(draftAt).getTime() - now().getTime() > TOO_CLOSE_MS;

    return (
        <>
            {createPortal(
                <button
                    ref={btnRef}
                    type="button"
                    className={`gds-m3-tab nav-gear${active || open ? ' gds-m3-tab--active' : ''}`}
                    data-host={isHost || undefined}
                    data-just-drafted={(justDrafted && onShare !== undefined) || undefined}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onClick={() => setOpen((o) => !o)}
                >
                    <span className="gds-m3-tab__indicator" aria-hidden="true" />
                    <span className="gds-m3-tab__icon" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 256 256" fill="currentColor" className="gds-m3-tab__icon-bold">
                            <path d={DOTS_BOLD} />
                        </svg>
                        <svg width="20" height="20" viewBox="0 0 256 256" fill="currentColor" className="gds-m3-tab__icon-fill">
                            <path d={DOTS_FILL} />
                        </svg>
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
                        {canPlan && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" aria-expanded={calendars} onClick={() => setCalendars((c) => !c)}>
                                <CalendarIcon size={18} /> Add draft to calendar
                                <ChevronDownIcon size={16} className={`gds-dropdown__chevron${calendars ? ' gds-dropdown__chevron--open' : ''}`} />
                            </button>
                        )}
                        {canPlan && calendars && (
                            <PageErrorBoundary path="calendar">
                                <Suspense fallback={null}>
                                    <DraftCalendarChoices membership={undrafted!} onDone={() => setOpen(false)} />
                                </Suspense>
                            </PageErrorBoundary>
                        )}
                        {onDraftResults && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onDraftResults)}>
                                <LineupIcon name="draft" /> Draft results
                            </button>
                        )}
                        {onShare && (
                            <button type="button" role="menuitem" data-menu-share className="gds-dropdown__item" onClick={pick(onShare)}>
                                <ShareFatIcon size={18} /> Share team stats
                            </button>
                        )}
                        {onDownloadRoster && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onDownloadRoster)}>
                                <DownloadSimpleIcon size={18} /> Download roster
                            </button>
                        )}
                        {onCopyInvite && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onCopyInvite)}>
                                <LinkSimpleIcon size={18} /> {full ? 'Copy league link' : 'Copy league invite link'}
                            </button>
                        )}
                        {post && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onPost)}>
                                <DiscordIcon size={18} /> {post === 'edit' ? 'Edit Discord post' : 'Post to Gymcord'}
                            </button>
                        )}
                        {onSpecLink && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onSpecLink)}>
                                <DraftIcon name="eye" size={18} /> Get a spec link
                            </button>
                        )}
                        {onTeamSettings && (
                            <button type="button" role="menuitem" className="gds-dropdown__item" onClick={pick(onTeamSettings)}>
                                <GearIcon size={18} /> Team settings
                            </button>
                        )}
                        {/* Under a line: only the league's host sees it. */}
                        {isHost && (
                            <button type="button" role="menuitem" data-menu-settings className="gds-dropdown__item nav-gear-menu__sep" onClick={pick(onLeagueSettings)}>
                                <GearIcon size={18} /> League settings
                            </button>
                        )}
                        {onAdmin && (
                            <button type="button" role="menuitem" className={`gds-dropdown__item${isHost ? '' : ' nav-gear-menu__sep'}`} onClick={pick(onAdmin)}>
                                <LockIcon size={18} /> Admin
                            </button>
                        )}
                    </div>,
                    document.body
                )}
        </>
    );
}
