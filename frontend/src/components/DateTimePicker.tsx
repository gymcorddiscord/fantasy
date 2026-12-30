import { useEffect, useRef, type MouseEvent } from 'react';
import { DateTimePicker as DSDateTimePicker, type DateTimePickerProps } from 'gymcord-design-system';

/**
 * The design system's date and time picker, made to work inside a pop-up. Use this one everywhere.
 * In a pop-up the calendar takes room of its own (styles/screens.css), so the pop-up grows with it.
 */
export function DateTimePicker(props: DateTimePickerProps) {
    const box = useRef<HTMLDivElement>(null);

    /* The calendar closes the moment you press outside it. In a pop-up that moves Save away before the click lands,
       so there it stays open until you tap the date again. An open menu still needs the press to close itself. */
    useEffect(() => {
        const dialog = box.current?.closest('.gds-dialog');
        if (!dialog) return;
        const keepOpen = (e: globalThis.MouseEvent) => {
            const at = e.target as Node;
            if (!box.current?.querySelector('.gds-datetimepicker__panel') || !dialog.contains(at) || box.current.contains(at)) return;
            const menuOpen = [...dialog.querySelectorAll('[aria-expanded="true"]')].some((m) => !box.current!.contains(m));
            if (!menuOpen) e.stopPropagation();
        };
        document.body.addEventListener('mousedown', keepOpen);
        return () => document.body.removeEventListener('mousedown', keepOpen);
    }, []);

    /** On small screens the pop-up still scrolls: show the calendar, not only its first row. */
    function reveal(e: MouseEvent) {
        if (!(e.target as Element).closest('.gds-datetimepicker__trigger')) return;
        requestAnimationFrame(() => box.current?.querySelector('.gds-datetimepicker__panel')?.scrollIntoView({ block: 'nearest' }));
    }

    return (
        <div ref={box} className="date-time" onClick={reveal}>
            <DSDateTimePicker {...props} />
        </div>
    );
}
