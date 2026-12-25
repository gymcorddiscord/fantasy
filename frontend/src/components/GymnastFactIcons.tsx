import type { ReactNode } from 'react';
import type { GymnastFacts } from '../lib/gymnastFacts';
import { transfersOf } from '../lib/transfers';
import { HelpTip } from './HelpTip';
import { SchoolLogo } from './SchoolLogo';

// Phosphor's light icons on their 256 grid, with lines 12 wide. The rest of the site's are bolder, too heavy beside her name.
const PATHS = {
    transfer: 'M200,170a30.05,30.05,0,0,0-29.4,24H72a34,34,0,0,1,0-68h96a38,38,0,0,0,0-76H72a6,6,0,0,0,0,12h96a26,26,0,0,1,0,52H72a46,46,0,0,0,0,92h98.6A30,30,0,1,0,200,170Zm0,48a18,18,0,1,1,18-18A18,18,0,0,1,200,218Z',
    elite: 'M244.52,100.05l-56-64A6,6,0,0,0,184,34H72a6,6,0,0,0-4.52,2l-56,64a6,6,0,0,0,.13,8l112,120a6,6,0,0,0,8.78,0l112-120A6,6,0,0,0,244.52,100.05ZM75.94,110l34.6,86.49L29.81,110Zm91.2,0L128,207.84,88.86,110ZM92,98l36-48,36,48Zm88.06,12h46.13l-80.73,86.49Zm46.72-12H179L140,46h41.28ZM74.72,46H116L77,98H29.22Z',
    major: 'M250.82,90.71l-120-64a5.94,5.94,0,0,0-5.64,0l-120,64a6,6,0,0,0,0,10.58L34,116.67v49.62a14,14,0,0,0,3.55,9.32C50.42,189.94,79.29,214,128,214a127.21,127.21,0,0,0,50-9.73V240a6,6,0,0,0,12,0V198.35a113.18,113.18,0,0,0,28.45-22.75,13.91,13.91,0,0,0,3.55-9.31V116.67l28.82-15.38a6,6,0,0,0,0-10.58ZM128,202c-44,0-70-21.56-81.52-34.41a2,2,0,0,1-.48-1.3V123.07l79.18,42.22a6,6,0,0,0,5.64,0L178,140.13v51C165,197.35,148.45,202,128,202Zm82-35.71a2,2,0,0,1-.48,1.3A100.25,100.25,0,0,1,190,184.3V133.73l20-10.66Zm-22.15-45a6.27,6.27,0,0,0-1-.71l-56-29.86a6,6,0,0,0-5.64,10.58L175.25,128,128,153.2,20.75,96,128,38.8,235.25,96Z',
    injury: 'M216,58H174V48a22,22,0,0,0-22-22H104A22,22,0,0,0,82,48V58H40A14,14,0,0,0,26,72V200a14,14,0,0,0,14,14H216a14,14,0,0,0,14-14V72A14,14,0,0,0,216,58ZM94,48a10,10,0,0,1,10-10h48a10,10,0,0,1,10,10V58H94ZM218,200a2,2,0,0,1-2,2H40a2,2,0,0,1-2-2V72a2,2,0,0,1,2-2H216a2,2,0,0,1,2,2Zm-60-64a6,6,0,0,1-6,6H134v18a6,6,0,0,1-12,0V142H104a6,6,0,0,1,0-12h18V112a6,6,0,0,1,12,0v18h18A6,6,0,0,1,158,136Z',
    place: 'M128,66a38,38,0,1,0,38,38A38,38,0,0,0,128,66Zm0,64a26,26,0,1,1,26-26A26,26,0,0,1,128,130Zm0-112a86.1,86.1,0,0,0-86,86c0,30.91,14.34,63.74,41.47,94.94a252.32,252.32,0,0,0,41.09,38,6,6,0,0,0,6.88,0,252.32,252.32,0,0,0,41.09-38c27.13-31.2,41.47-64,41.47-94.94A86.1,86.1,0,0,0,128,18Zm0,206.51C113,212.93,54,163.62,54,104a74,74,0,0,1,148,0C202,163.62,143,212.93,128,224.51Z'
};

export const LightIcon = ({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) => (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
        <path d={PATHS[name]} />
    </svg>
);

/** These go by the code on scoreboards instead of a shape. */
const CODES: Record<string, string> = { Israel: 'ISR', Philippines: 'PHI' };

/** The outline of her home state or country. */
function Home({ facts }: { facts: GymnastFacts }) {
    const code = facts.country && CODES[facts.country];
    if (code) return <span className="gsheet__country">{code}</span>;
    if (!facts.shape) return <LightIcon name="place" />;
    // 12.375 of 264 is as thick as the other icons' 12 of 256. Filled in, Florida looks like a gun this small.
    return (
        <svg width="20" height="20" viewBox="-4 -4 264 264" fill="none" stroke="currentColor" strokeWidth="12.375" strokeLinejoin="round" aria-hidden="true">
            <path d={facts.shape} />
        </svg>
    );
}

/** Her transfers and a few things about her, one icon each, beside her name. Point at one or tap it to read it. */
export function GymnastFactIcons({ gymnastId, facts, statsHidden }: { gymnastId: number; facts: GymnastFacts | null; statsHidden: boolean }) {
    const moves = transfersOf(gymnastId);
    const icons: { icon: ReactNode; says: string; shows?: ReactNode }[] = [];
    if (moves.length > 0)
        icons.push({
            icon: <LightIcon name="transfer" />,
            says: moves.map((t) => `Transferred from ${t.school.shortName} for ${t.season} season`).join('. '),
            // The button says the school's name, so the logo doesn't need to.
            shows: moves.map((t) => (
                <span key={t.season} className="gsheet__move">
                    Transferred from {t.school.logoUrl ? <SchoolLogo team={t.school} size={22} /> : t.school.shortName} for {t.season} season
                </span>
            ))
        });
    if (facts?.home) icons.push({ icon: <Home facts={facts} />, says: facts.home });
    // Says how good she is, so hard mode hides it too.
    if (facts?.elite && !statsHidden) icons.push({ icon: <LightIcon name="elite" />, says: 'Has competed elite' });
    if (facts?.major) icons.push({ icon: <LightIcon name="major" />, says: `Major: ${facts.major}` });
    if (icons.length === 0) return null;
    return (
        <ul className="gsheet__facts">
            {icons.map(({ icon, says, shows }) => (
                <li key={says}>
                    <HelpTip label={says} icon={icon}>
                        {shows}
                    </HelpTip>
                </li>
            ))}
        </ul>
    );
}
