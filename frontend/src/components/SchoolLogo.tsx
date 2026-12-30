import { useState } from 'react';
import type { NcaaTeam } from '../lib/api';
import { schoolLogoSrc } from '../lib/schoolLogo';

/** School logo, falling back to initials on the school's color when there's no image. */
export function SchoolLogo({ team, size = 28 }: { team: Pick<NcaaTeam, 'shortName' | 'logoUrl' | 'color'>; size?: number }) {
    const [failed, setFailed] = useState(false);
    // An alias doesn't have a school yet.
    if (!team.shortName) return null;
    const initials = team.shortName
        .replace(/[^A-Za-z ]/g, '')
        .split(' ')
        .filter(Boolean)
        .map((w) => w[0])
        .join('')
        .slice(0, 3)
        .toUpperCase();
    if (team.logoUrl && !failed) {
        return (
            <img
                className={`school-logo${size >= 40 ? ' school-logo--lg' : ''}`}
                src={schoolLogoSrc(team.logoUrl)}
                alt={team.shortName}
                width={size}
                height={size}
                style={{ width: size, height: size }}
                loading="lazy"
                onError={() => setFailed(true)}
            />
        );
    }
    return (
        <span className={`school-logo school-logo--initials${size >= 40 ? ' school-logo--lg' : ''}`} style={{ width: size, height: size, background: team.color ?? undefined }} aria-label={team.shortName}>
            {initials}
        </span>
    );
}
