import { useAliasNames } from '../lib/aliases';
import { CSSProperties } from 'react';
import type { Gymnast, NcaaTeam } from '../lib/api';
import { SCHOOL_COLORS } from '../lib/schoolColors';
import { SchoolLogo } from './SchoolLogo';

function light(hex: string) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The color of a school's stripe: its main color, or its second one where the main would vanish into the page (near-black in dark mode, near-white in light mode). */
export function schoolStripe(team: NcaaTeam) {
    const [main, second] = SCHOOL_COLORS[team.slug] ?? ['#35354F', '#D4D4DF'];
    const l = light(main);
    return { onDark: l < 0.03 && light(second) > l ? second : main, onLight: l > 0.6 && light(second) < l ? second : main };
}

export function schoolLook(team: NcaaTeam): CSSProperties {
    const { onDark, onLight } = schoolStripe(team);
    return { '--on-dark': onDark, '--on-light': onLight } as CSSProperties;
}

/** One player's picks as tiles, each with a stripe in the school's color and its logo. */
export function TeamWall({ gymnasts, onOpen }: { gymnasts: Gymnast[]; onOpen: (g: Gymnast) => void }) {
    const names = useAliasNames();
    return (
        <ol className="wall">
            {gymnasts.map((g) => (
                <li key={g.id}>
                    <button type="button" className="wall__tile" style={schoolLook(g.team)} onClick={() => onOpen(g)}>
                        <span className="wall__name">
                            <span>{g.firstName}</span>
                            <strong>{g.lastName}</strong>
                            {names.has(g.id) && <small>{names.get(g.id)}</small>}
                        </span>
                        <SchoolLogo team={g.team} size={28} />
                    </button>
                </li>
            ))}
        </ol>
    );
}
