import { Button } from 'gymcord-design-system';
import { WHEEL_RULE, type Wheel } from '../lib/wheel';
import { DraftIcon } from './DraftIcons';

/** What the "How it works" pop-ups of a live and a slow draft share. */

export function WheelStep({ wheel }: { wheel: Wheel }) {
    return (
        <li>
            <DraftIcon name="wheel" size={24} />
            <div>
                <strong>It’s a wheelie draft</strong>
                <p>{WHEEL_RULE[wheel]}</p>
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
