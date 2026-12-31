import { ComponentType, MouseEvent, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { AnalyticsIcon, DownloadSimpleIcon, InfoIcon, InjuryIcon, LockIcon, TrophyIcon } from 'gymcord-design-system';
import { CURRENT_VERSION } from '../lib/changelog';
import { isInstalled } from '../lib/homeScreen';
import { useAuth } from '../lib/AuthContext';
import { FeedbackButton } from './FeedbackButton';
import { LineupIcon } from './LineupIcons';

type FooterLink = { label: string; href: string; icon: ComponentType<{ size?: number }>; newTab?: boolean };

const HeartIcon = ({ size }: { size?: number }) => <LineupIcon name="heart" size={size} />;

/** Phosphor's Megaphone (bold, like the rest), turned to face right and up. The design system doesn't have one. */
function MegaphoneIcon({ size = 18 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor">
            <path transform="rotate(-15 128 128) translate(256 0) scale(-1 1)" d="M252,120a52.06,52.06,0,0,0-52-52H160.32c-3.44-.21-52.6-4-99.46-43.3A20,20,0,0,0,28,40V200a19.8,19.8,0,0,0,11.54,18.12,19.86,19.86,0,0,0,21.32-2.81A192.92,192.92,0,0,1,144,174.47v26.2a20,20,0,0,0,8.9,16.64,11.35,11.35,0,0,0,1.39.8l14.44,7.06A20,20,0,0,0,198.37,213l11.09-41.82A52.07,52.07,0,0,0,252,120ZM52,191.63V48.4c36.17,28.07,72.17,38.1,92,41.66V150C124.17,153.52,88.17,163.55,52,191.63ZM176.39,202.2,168,198.1V172h16.4ZM200,148H168V92h32a28,28,0,1,1,0,56Z" />
        </svg>
    );
}

function LinkGroup({ id, title, links }: { id: string; title: string; links: FooterLink[] }) {
    return (
        <nav className={`site-footer__group site-footer__group--${id}`} aria-labelledby={`footer-${id}`}>
            <h2 id={`footer-${id}`}>{title}</h2>
            <ul>
                {links.map(({ label, href, icon: Icon, newTab }) => (
                    <li key={label}>
                        <a href={href} {...(newTab && { target: '_blank', rel: 'noopener noreferrer' })}>
                            <span aria-hidden="true"><Icon size={18} /></span>
                            {label}
                        </a>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/**
 * The app's own footer: the design system's only does one long row of links.
 * Pages that don't belong in the main navigation go here: things to use under
 * Resources, things to read about the site under About.
 */
export function Footer() {
    const { user } = useAuth();
    const { pathname } = useLocation();
    // The footer is at the bottom, so a page opened from it would start partway down. Scroll once the new page is up,
    // not on the tap, so Back still finds the old page where it was left.
    const opening = useRef(false);
    useLayoutEffect(() => {
        if (opening.current) window.scrollTo(0, 0);
        opening.current = false;
    }, [pathname]);
    function onClick(e: MouseEvent) {
        const href = (e.target as Element).closest('a')?.getAttribute('href');
        // Other sites, and links opened in a new tab, leave this page as it is.
        if (!href?.startsWith('#/') || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (href === `#${pathname}`) window.scrollTo(0, 0);
        else opening.current = true;
    }
    const resources: FooterLink[] = [
        ...(user ? [{ label: 'Gymnast stats', href: '#/gymnasts', icon: AnalyticsIcon }, { label: 'Injuries', href: '#/injuries', icon: InjuryIcon }] : []),
        ...(isInstalled() ? [] : [{ label: 'Add to your phone', href: '#/add-to-phone', icon: DownloadSimpleIcon }])
    ];
    const about: FooterLink[] = [
        { label: 'Why Gymcord Fantasy?', href: '#/why', icon: TrophyIcon },
        { label: 'FAQ', href: '#/faq', icon: InfoIcon },
        { label: 'Updates', href: '#/updates', icon: MegaphoneIcon },
        { label: 'Credits', href: '#/credits', icon: HeartIcon },
        { label: 'Terms & Privacy', href: 'https://gymcorddiscord.github.io/gymcord-home/terms.html', icon: LockIcon, newTab: true }
    ];
    return (
        <footer className="site-footer" onClick={onClick}>
            <div className="site-footer__in">
                <div className="site-footer__top">
                    <LinkGroup id="resources" title="Resources" links={resources} />
                    <LinkGroup id="about" title="About" links={about} />
                    {/* The feedback page has its own form. */}
                    {pathname !== '/feedback' && (
                        <div className="site-footer__feedback">
                            <h2>Feedback</h2>
                            <p>Something wrong or missing? Tell us and we’ll fix it!</p>
                            <FeedbackButton />
                        </div>
                    )}
                </div>
                <div className="site-footer__end">
                    <p>Site may have mistakes and was made by well-intended gymnastics fans.</p>
                    <p>Made with &lt;3 by Gymcord &middot; {CURRENT_VERSION}</p>
                </div>
            </div>
        </footer>
    );
}
