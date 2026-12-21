import { Footer as DSFooter } from 'gymcord-design-system';
import { CURRENT_VERSION } from '../lib/changelog';
export function Footer() {
    return <DSFooter version={CURRENT_VERSION} links={[{ label: 'Updates', href: '#/updates', external: false }, { label: 'Credits', href: '#/credits', external: false }]} />;
}
