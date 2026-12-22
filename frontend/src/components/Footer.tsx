import { Footer as DSFooter } from 'gymcord-design-system';
import { CURRENT_VERSION } from '../lib/changelog';
import { isInstalled } from '../lib/homeScreen';
export function Footer() {
    return <DSFooter version={CURRENT_VERSION} links={[...(isInstalled() ? [] : [{ label: 'Add to your phone', href: '#/add-to-phone', external: false }]), { label: 'Updates', href: '#/updates', external: false }, { label: 'Credits', href: '#/credits', external: false }]} />;
}
