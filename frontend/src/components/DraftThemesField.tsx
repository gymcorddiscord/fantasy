import type { ReactNode } from 'react';
import { MoreOptions } from './MoreOptions';
import '../styles/every-team.css';

export type DraftThemes = 'none' | 'each' | 'set' | 'spun';
const CHOICES: { value: DraftThemes; label: string; note?: string; says: string }[] = [
    { value: 'none', label: 'No themes', says: 'None' },
    { value: 'each', label: 'Every team has one of each', note: 'Like a senior and a transfer, in any round', says: 'One of each' },
    { value: 'set', label: 'Theme rounds, in order', note: 'Like seniors in round 1 and transfers in round 2', says: 'Theme rounds' },
    { value: 'spun', label: 'Theme rounds on a wheel', note: 'The first player in each round spins for its theme', says: 'Theme rounds on a wheel' }
];
export const NOT_WITH_WHEEL = 'Doesn’t work with a wheelie draft';

/** One folded line for drafts with themes. `children` shows once there are some. */
export function DraftThemesField({ value, onChange, canSpin, blocked, alert, children }: { value: DraftThemes; onChange: (v: DraftThemes) => void; /** False where there's nobody to spin: an autodraft. */ canSpin: boolean; /** Why every team can't have one of each here. */ blocked?: string | null; /** What stops the host from saving, as the folded line's answer. */ alert?: string; children?: ReactNode }) {
    return (
        <MoreOptions title="Draft themes" current={alert ?? CHOICES.find((c) => c.value === value)!.says} alert={Boolean(alert)} startOpen={value !== 'none'}>
            <div className="pool-limit pl et-theme" role="radiogroup" aria-label="Draft themes">
                {CHOICES.filter((c) => canSpin || c.value !== 'spun').map((c) => (
                    <label key={c.value} className="ls-check">
                        <input type="radio" name="draft-themes" checked={value === c.value} disabled={c.value === 'each' && value !== 'each' && Boolean(blocked)} onChange={() => onChange(c.value)} />
                        <span>
                            {c.label}
                            {c.note && <small>{(c.value === 'each' && blocked) || c.note}</small>}
                        </span>
                    </label>
                ))}
            </div>
            {value !== 'none' && children}
        </MoreOptions>
    );
}
