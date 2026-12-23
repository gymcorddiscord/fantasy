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
