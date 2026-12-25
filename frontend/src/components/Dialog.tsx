import { Dialog as DSDialog, type DialogProps } from 'gymcord-design-system';
import { useBackCloses } from '../lib/backButton';

/** The design system's pop-up, which Back closes too. Every pop-up uses this one. */
export function Dialog(props: DialogProps) {
    useBackCloses(props.open, props.onClose);
    return <DSDialog {...props} />;
}
