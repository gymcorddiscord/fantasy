import { ComponentType } from 'react';
import { useLocation } from 'react-router-dom';
import { AnalyticsIcon, DownloadSimpleIcon, InfoIcon, LockIcon, TrophyIcon } from 'gymcord-design-system';
import { CURRENT_VERSION } from '../lib/changelog';
import { isInstalled } from '../lib/homeScreen';
import { useAuth } from '../lib/AuthContext';
import { FeedbackButton } from './FeedbackButton';
import { LineupIcon } from './LineupIcons';

type FooterLink = { label: string; href: string; icon: ComponentType<{ size?: number }>; newTab?: boolean };

const HeartIcon = ({ size }: { size?: number }) => <LineupIcon name="heart" size={size} />;

/** Phosphor's MegaphoneSimple (bold, like the rest). The design system doesn't have one. */
function MegaphoneIcon({ size = 18 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor">
            <path d="M229.7,82.84l-175.94-54-.16-.05A20,20,0,0,0,28,48V192a20,20,0,0,0,19.94,20,20.38,20.38,0,0,0,5.66-.81l.16,0,78.24-24V196a20,20,0,0,0,20,20h32a20,20,0,0,0,20-20V165.06l25.7-7.89A20.1,20.1,0,0,0,244,138V102A20.1,20.1,0,0,0,229.7,82.84ZM52,186.58V53.43L132,78V162ZM180,192H156V179.78l24-7.36Zm40-56.95-64,19.63V85.33L220,105Z" />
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
    const resources: FooterLink[] = [
        { label: 'Gymnast stats', href: user ? '#/gymnasts' : '#/public/gymnasts', icon: AnalyticsIcon },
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
        <footer className="site-footer">
            <div className="site-footer__in">
                <div className="site-footer__top">
                    <LinkGroup id="resources" title="Resources" links={resources} />
                    <LinkGroup id="about" title="About" links={about} />
                    {/* The feedback page has its own form. */}
                    {pathname !== '/feedback' && (
                        <div className="site-footer__feedback">
                            <h2>Feedback</h2>
                            <p>Something wrong or missing? Tell us.</p>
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
