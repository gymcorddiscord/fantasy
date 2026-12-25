/**
 * The X and the drag dots beside a gymnast. The design system only has them in bold, and on every row
 * that competes with the names, so these are lighter: Phosphor's shapes at its regular weight, with the dots
 * a touch bigger, because dots look thinner than a line. Sized in CSS (.dl-remove and .dls__grip).
 */
const box = { width: 20, height: 20, viewBox: '0 0 256 256', 'aria-hidden': true } as const;

export const RemoveIcon = () => (
    <svg {...box} fill="none" stroke="currentColor" strokeWidth={16} strokeLinecap="round">
        <path d="M56 56 200 200M200 56 56 200" />
    </svg>
);

export const DragIcon = () => (
    <svg {...box} fill="currentColor">
        {[60, 128, 196].flatMap((y) => [92, 164].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r={13} />))}
    </svg>
);

/** Closes a card for good. Phosphor's light X, the same as on a gymnast's pop-up (--thin-x in screens.css). Sized in CSS. */
export const ThinCloseIcon = () => (
    <svg {...box} fill="currentColor">
        <path d="M204.24,195.76a6,6,0,1,1-8.48,8.48L128,136.49,60.24,204.24a6,6,0,0,1-8.48-8.48L119.51,128,51.76,60.24a6,6,0,0,1,8.48-8.48L128,119.51l67.76-67.75a6,6,0,0,1,8.48,8.48L136.49,128Z" />
    </svg>
);
