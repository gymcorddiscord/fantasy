/** Tiny inline trend line: last point marked, no axes. Values plotted on their own min-max range. */
export function Sparkline({ values, width = 72, height = 22, label }: { values: number[]; width?: number; height?: number; label?: string }) {
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 0.1;
    const pad = 3;
    const pts = values.map((v, i) => {
        const x = pad + (i / (values.length - 1)) * (width - pad * 2);
        const y = pad + (1 - (v - min) / span) * (height - pad * 2);
        return [x, y] as const;
    });
    const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const [lx, ly] = pts[pts.length - 1];
    return (
        <span className="sparkline" title={label}>
            <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? 'Score trend'}>
                <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
                <circle cx={lx} cy={ly} r={2.5} fill="currentColor" />
            </svg>
            {label && <span className="sparkline__label">{label}</span>}
        </span>
    );
}
