import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GearIcon, InfoIcon } from 'gymcord-design-system';

/**
 * Adds an Info tab and a settings gear (team settings for everyone, plus league settings for the host) to the
 * end of the design system's league nav bar. The design system's tab list is
 * fixed, and the stable site builds from the same design system, so these are
 * rendered into its nav row from here rather than changing the shared header.
 */
export function LeagueNavExtras({
    active,
    isHost,
    onInfo,
    onSettings
}: {
    active: boolean;
    isHost: boolean;
    onInfo: () => void;
    onSettings: () => void;
}) {
    const [row, setRow] = useState<HTMLElement | null>(null);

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

    if (!row) return null;
    return createPortal(
        <>
            <button
                type="button"
                role="tab"
                aria-selected={active}
                className={`gds-m3-tab${active ? ' gds-m3-tab--active' : ''}`}
                onClick={onInfo}
            >
                <span className="gds-m3-tab__indicator" aria-hidden="true" />
                <span className="gds-m3-tab__icon" aria-hidden="true">
                    <InfoIcon size={20} className="gds-m3-tab__icon-bold" />
                    <InfoIcon size={20} className="gds-m3-tab__icon-fill" />
                </span>
                <span className="gds-m3-tab__label">Info</span>
            </button>
            {(
                <button type="button" className="gds-m3-tab nav-gear" aria-label={isHost ? 'Team and league settings' : 'Team settings'} title={isHost ? 'Team and league settings' : 'Team settings'} onClick={onSettings}>
                    <span className="gds-m3-tab__indicator" aria-hidden="true" />
                    <span className="gds-m3-tab__icon" aria-hidden="true">
                        <GearIcon size={20} className="gds-m3-tab__icon-bold" />
                    </span>
                </button>
            )}
        </>,
        row
    );
}
