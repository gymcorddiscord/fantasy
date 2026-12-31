import type { ReactNode } from 'react';
import { MoreOptions } from './MoreOptions';
import { Radio } from './Radio';
import { WHEEL_PICKS, WHO_SPINS, YOU_PICK } from '../lib/roundThemes';
import type { Wheel } from '../lib/wheel';
import '../styles/every-team.css';

/** Theme rounds on a wheel are a choice about how players pick, so they're in SpinThemes. 'each' is one of the limits in PoolLimitField. */
export type DraftThemes = 'none' | 'each' | 'set';
/** For whoever has a wheel too: it goes with the themes. */
const WITH_WHEEL: Record<Wheel, string> = {
    school: 'The school wheel lands on a school with someone who fits, like a senior in round 1',
    gymnast: 'The gymnast wheel lands on someone who fits, like a senior in round 1'
};
/** The line's name. HostNews looks for it. */
export const THEMES_LINE = 'A theme for each round';
/** A league has one or the other. */
export const NOT_WITH_THEMES = 'Doesn’t work with a theme for each round';
export const NOT_WITH_WHEEL = 'Doesn’t work with a wheel for schools or gymnasts';

/** One folded line for theme rounds. `children` shows once there are some. */
export function DraftThemesField({ value, onChange, wheel, spun, alert, children }: { value: DraftThemes; onChange: (v: DraftThemes) => void; /** The wheel for schools or gymnasts, if there is one. */ wheel?: Wheel | null; /** A wheel picks each round's theme, so there's nothing to choose here: where to change that. */ spun?: ReactNode | false; /** What stops the host from saving, as the folded line's answer. */ alert?: string; children?: ReactNode }) {
    const on = value === 'set';
    return (
        <MoreOptions title={THEMES_LINE} hint={spun || on ? undefined : 'Like seniors in round 1, transfers in round 2'} current={alert ?? (spun ? 'A wheel picks' : on ? 'You pick' : 'None')} alert={Boolean(alert)} startOpen={Boolean(alert)}>
            {spun || (
                <div className="pool-limit pl" role="radiogroup" aria-label={THEMES_LINE}>
                    <Radio name="draft-themes" label="No themes" on={!on} onChange={() => value !== 'each' && onChange('none')} />
                    <Radio name="draft-themes" label={YOU_PICK} note={value === 'each' ? 'Doesn’t work with one of each on every team, under Limits' : wheel ? WITH_WHEEL[wheel] : 'Like seniors in round 1 and transfers in round 2'} on={on} disabled={value === 'each'} onChange={() => onChange('set')} />
                </div>
            )}
            {(spun || on) && children}
        </MoreOptions>
    );
}

/** In League settings, for leagues with no wheel or a wheel for schools or gymnasts. */
export type ThemeWheel = 'none' | 'spun' | 'own';
export function ThemeWheelField({ value, onChange, blocked }: { value: ThemeWheel; onChange: (v: ThemeWheel) => void; /** There's a wheel for schools or gymnasts already. */ blocked: boolean }) {
    return (
        <div className="pool-limit pl" role="radiogroup" aria-label="Theme wheel">
            <Radio name="theme-wheel" label="No theme wheel" on={value === 'none'} onChange={() => onChange('none')} />
            <Radio name="theme-wheel" label={WHEEL_PICKS} note={WHO_SPINS} on={value === 'spun'} onChange={() => onChange('spun')} />
            <Radio name="theme-wheel" label="Spin for a theme on every turn" note={blocked ? 'Doesn’t work with a wheel for schools or gymnasts' : 'Every team gets each theme once, in its own random order'} on={value === 'own'} disabled={blocked && value !== 'own'} onChange={() => onChange('own')} />
        </div>
    );
}

/** On the page about how players pick, because it goes with picking anyone and with both wheels. */
export function SpinThemes({ on, wheel, next, where, onChange }: { on: boolean; /** The wheel for schools or gymnasts, if there is one. */ wheel?: Wheel | null; /** Where to pick the themes, once it's on. */ next?: string | false; /** Where Draft themes is. */ where: string; onChange: (on: boolean) => void }) {
    return (
        <div className="pool-limit pl">
            <label className="ls-check">
                <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
                <span>
                    {WHEEL_PICKS}
                    <small>{WHO_SPINS} If it lands on seniors, {wheel === 'gymnast' ? 'the gymnast wheel only has seniors that round' : wheel === 'school' ? 'everyone spins for a school and picks a senior there' : 'everyone picks a senior that round'}.{on ? next && ` ${next}` : ` To pick the themes yourself, leave this off and use “A theme for each round” ${where}.`}</small>
                </span>
            </label>
        </div>
    );
}

/** In place of the turn orders to pick from. The database only takes this one with a wheel for the themes. */
export const RotatingOnly = () => (
    <p className="rotating-only">
        Rotating (1, 2, 3, 2, 3, 1)
        <small>Drafts with a theme wheel always use this order, so everyone gets a turn spinning.</small>
    </p>
);
