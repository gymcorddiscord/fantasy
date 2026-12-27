import { useRef } from 'react';
import { Dialog as DSDialog, type DialogProps } from 'gymcord-design-system';
import { useBackCloses } from '../lib/backButton';
import { usePopIn } from '../lib/motion';

/** The design system's pop-up, which Back closes too, and which eases in. Every pop-up uses this one. */
export function Dialog(props: DialogProps) {
    const box = useRef<HTMLDivElement>(null);
    useBackCloses(props.open, props.onClose);
    usePopIn(box, props.open);
    if (!props.open) return null;
    return (
        <div ref={box} style={{ display: 'contents' }}>
            <DSDialog {...props} />
        </div>
    );
}
