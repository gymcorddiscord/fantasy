import { Footer as DSFooter } from 'gymcord-design-system';
import { CURRENT_VERSION } from '../lib/changelog';
import { isInstalled } from '../lib/homeScreen';
import { useAuth } from '../lib/AuthContext';

export function Footer() {
    const { user } = useAuth();
    const links = [
        { label: 'FAQ', href: '#/faq', external: false },
        { label: 'Gymnast stats', href: user ? '#/gymnasts' : '#/public/gymnasts', external: false },
        ...(isInstalled() ? [] : [{ label: 'Add to your phone', href: '#/add-to-phone', external: false }]),
        { label: 'Updates', href: '#/updates', external: false },
        { label: 'Credits', href: '#/credits', external: false }
    ];
    return (
        <>
            <DSFooter version={CURRENT_VERSION} links={links} />
            <p className="footer-note">Site may have mistakes and was made by well-intended gymnastics fans.</p>
        </>
    );
}
