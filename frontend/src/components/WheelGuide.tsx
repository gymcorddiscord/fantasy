import { Button } from 'gymcord-design-system';
import { roundsRule } from '../lib/roundThemes';
import { WHEEL_LEAVES_OUT, WHEEL_MIXED, WHEEL_RULE, type Wheel } from '../lib/wheel';
import { DraftIcon } from './DraftIcons';

/** What the "How it works" pop-ups of a live and a slow draft share. */

export function WheelStep({ wheel, mixed, readyOnly }: { wheel: Wheel; /** Not the same wheel in every round. */ mixed?: boolean; readyOnly?: boolean }) {
    return (
        <li>
            <DraftIcon name="wheel" size={24} />
            <div>
                <strong>It’s a wheelie draft</strong>
                <p>{mixed ? WHEEL_MIXED : WHEEL_RULE[wheel]} Hold the button to turn it, and let go when you like.{!mixed && wheel === 'gymnast' && readyOnly && ` ${WHEEL_LEAVES_OUT}`}</p>
            </div>
        </li>
    );
}

export function ThemeStep({ spun }: { spun: boolean }) {
    return (
        <li>
            {spun ? <DraftIcon name="wheel" size={24} /> : <DraftIcon name="rounds" size={24} />}
            <div>
                <strong>It’s a draft with theme rounds</strong>
                <p>{roundsRule(spun)} If nobody who fits is left, you can pick anyone.</p>
            </div>
        </li>
    );
}

/** On a gymnast wheel there's no draft list to make. */
export function GuideActions({ wheel, onMakeList, onClose }: { wheel?: Wheel | null; onMakeList: () => void; onClose: () => void }) {
    if (wheel === 'gymnast') return <Button onClick={onClose}>Got it</Button>;
    return (
        <>
            <Button variant="tertiary" onClick={onClose}>
                Not now
            </Button>
            <Button onClick={onMakeList}>Make my draft list</Button>
        </>
    );
}
