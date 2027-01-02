/** The host's shield (drawn here): an outer edge and a solid middle, with a see-through ring between them. */
const EDGE = 'M249,102 Q220.9,123 182,124 C180,190 208,238 249,252 C290,238 318,190 316,124 Q277.1,123 249,102 Z';
const RING = 'M249,118 Q226.3,136 195,137 C196,190 216,226 249,238 C282,226 302,190 303,137 Q271.7,136 249,118 Z';
const MIDDLE = 'M249,133 Q232.2,145 209,146 C209,184 222,213 249,223 C276,213 289,184 289,146 Q265.8,145 249,133 Z';

/** The shield in the color of the words beside it. It means "host" everywhere. */
export function HostShield({ size }: { size: number }) {
    return (
        <svg width={size} height={size} viewBox="172 100 154 154" fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d={EDGE + RING} />
            <path d={MIDDLE} />
        </svg>
    );
}

/** Marks a league you host in the league list, after the league's name. */
export function HostBadge() {
    return (
        <span className="league-host" role="img" aria-label="You host this league" title="You host this league">
            <HostShield size={12} />
        </span>
    );
}
