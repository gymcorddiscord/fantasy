import { useEffect, useMemo, useRef, useState } from 'react';

export interface LineSeries {
    key: string;
    label: string;
    /** CSS class that sets the stroke/fill color via custom properties (keeps light/dark steps in CSS). */
    className: string;
    values: (number | null)[];
    /** A straight guide through the weeks: dashed, with no dots, end label or tooltip row. */
    guide?: boolean;
    /** Shade the gap between this line and the series with this key. */
    shadeTo?: string;
}

/**
 * Week-by-week line chart: 2px lines, 8px end-markers with a surface ring,
 * a crosshair + one tooltip listing every series, a legend, direct end labels,
 * and a table view behind a toggle. Scores sit in a narrow band (e.g. 190-198),
 * so the y-axis fits the data instead of starting at zero (lines, not bars).
 */
export function WeekLineChart({ weeks, series, format = (n) => n.toFixed(3), height = 240 }: {
    weeks: number[];
    series: LineSeries[];
    format?: (n: number) => string;
    height?: number;
}) {
    const [hover, setHover] = useState<number | null>(null);
    const [showTable, setShowTable] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    // Draw at the real pixel width so text and strokes stay their true size.
    const [W, setW] = useState(640);
    useEffect(() => {
        const el = wrapRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth))));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const H = height;
    // The legend already names each line, so narrow screens give that room to the plot.
    const endLabels = W >= 520 && series.length > 1 && weeks.length > 1;
    const pad = { l: 44, r: endLabels ? 104 : 16, t: 14, b: 30 };
    const everyOther = W / Math.max(1, weeks.length) < 40;

    const { min, max, ticks } = useMemo(() => {
        const all = series.flatMap((s) => s.values.filter((v): v is number => v != null));
        let lo = all.length ? Math.min(...all) : 0;
        let hi = all.length ? Math.max(...all) : 1;
        if (hi - lo < 0.3) {
            lo -= 0.25;
            hi += 0.25;
        }
        const span = hi - lo;
        const step = span > 40 ? Math.ceil(span / 60) * 10 : span > 20 ? 5 : span > 8 ? 2 : span > 4 ? 1 : span > 1.25 ? 0.5 : 0.25;
        lo = Math.floor(lo / step) * step;
        hi = Math.ceil(hi / step) * step;
        const t: number[] = [];
        for (let v = lo; v <= hi + 1e-9; v += step) t.push(Number(v.toFixed(2)));
        return { min: lo, max: hi, ticks: t };
    }, [series]);

    const x = (i: number) => pad.l + (weeks.length <= 1 ? (W - pad.l - pad.r) / 2 : (i / (weeks.length - 1)) * (W - pad.l - pad.r));
    const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);

    function onMove(e: React.PointerEvent<SVGSVGElement>) {
        const svg = e.currentTarget;
        const rect = svg.getBoundingClientRect();
        const px = ((e.clientX - rect.left) / rect.width) * W;
        let best = 0;
        let bestD = Infinity;
        weeks.forEach((_, i) => {
            const d = Math.abs(x(i) - px);
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        });
        setHover(best);
    }

    const readable = series.filter((s) => !s.guide);
    // End labels sit level with their dots, pushed apart when two lines finish close together.
    const labelY = useMemo(() => {
        const last = readable
            .map((s) => ({ key: s.key, at: y([...s.values].reverse().find((v) => v != null) ?? min) }))
            .sort((a, b) => a.at - b.at);
        for (let i = 1; i < last.length; i++) last[i].at = Math.max(last[i].at, last[i - 1].at + 15);
        return new Map(last.map((l) => [l.key, l.at]));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [series, W, H]);

    // Keep the tooltip inside the chart at both ends.
    const tipLeftPct = hover != null ? (Math.min(Math.max(x(hover), 80), W - 80) / W) * 100 : 0;

    return (
        <div className="wlc" ref={wrapRef}>
            <div className="wlc__top">
                <ul className="wlc__legend">
                    {series.map((s) => (
                        <li key={s.key} className={`${s.className}${s.guide ? ' is-guide' : ''}`}>
                            <span className="wlc__key" aria-hidden="true" />
                            {s.label}
                        </li>
                    ))}
                </ul>
                <button type="button" className="wlc__table-btn" onClick={() => setShowTable((t) => !t)} aria-expanded={showTable}>
                    {showTable ? 'Hide table' : 'Show table'}
                </button>
            </div>
            <div className="wlc__plot">
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    width={W}
                    height={H}
                    role="img"
                    aria-label={`Weekly scores, ${readable.map((s) => s.label).join(' and ')}`}
                    onPointerMove={onMove}
                    onPointerLeave={() => setHover(null)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowRight') setHover((h) => Math.min((h ?? -1) + 1, weeks.length - 1));
                        if (e.key === 'ArrowLeft') setHover((h) => Math.max((h ?? weeks.length) - 1, 0));
                    }}
                    onBlur={() => setHover(null)}
                >
                    {ticks.map((t) => (
                        <g key={t}>
                            <line className="wlc__grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                            <text className="wlc__tick" x={pad.l - 8} y={y(t)} dy="0.35em" textAnchor="end">
                                {ticks.every((n) => n % 1 === 0) ? t : t.toFixed(ticks.every((n) => (n * 2) % 1 === 0) ? 1 : 2)}
                            </text>
                        </g>
                    ))}
                    {weeks.map((w, i) =>
                        everyOther && (weeks.length - 1 - i) % 2 ? null : (
                            <text key={w} className="wlc__tick" x={x(i)} y={H - 8} textAnchor="middle">
                                {i === 0 || (everyOther && i === 1) ? `Wk ${w}` : w}
                            </text>
                        )
                    )}
                    {hover != null && <line className="wlc__cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />}
                    {series.map((s) => {
                        const to = s.shadeTo && series.find((o) => o.key === s.shadeTo);
                        if (!to) return null;
                        // One shape per run of weeks that have both scores, so a missing week isn't shaded over.
                        const runs: number[][] = [];
                        weeks.forEach((_, i) => {
                            if (s.values[i] == null || to.values[i] == null) return;
                            const run = runs[runs.length - 1];
                            if (run && run[run.length - 1] === i - 1) run.push(i);
                            else runs.push([i]);
                        });
                        const edge = (v: (number | null)[], is: number[]) => is.map((i) => `${x(i).toFixed(1)},${y(v[i]!).toFixed(1)}`);
                        return runs.map((run) => (
                            <polygon key={`${s.key}-gap-${run[0]}`} className="wlc__gap" points={[...edge(s.values, run), ...edge(to.values, [...run].reverse())].join(' ')} />
                        ));
                    })}
                    {series.map((s) => {
                        const pts = s.values.map((v, i) => (v == null ? null : ([x(i), y(v)] as const)));
                        let d = '';
                        pts.forEach((p, i) => {
                            if (!p) return;
                            d += `${d && pts[i - 1] ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
                        });
                        const lastIdx = s.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop();
                        return (
                            <g key={s.key} className={`${s.className}${s.guide ? ' is-guide' : ''}`}>
                                <path className="wlc__line" d={d} />
                                {pts.map((p, i) =>
                                    p && !s.guide && (i === lastIdx || i === hover || (!pts[i - 1] && !pts[i + 1])) ? <circle key={i} className="wlc__dot" cx={p[0]} cy={p[1]} r={4.5} /> : null
                                )}
                                {endLabels && !s.guide && lastIdx != null && pts[lastIdx] && (
                                    <text className="wlc__end" x={pts[lastIdx]![0] + 10} y={labelY.get(s.key)} dy="0.35em">
                                        {s.label}
                                    </text>
                                )}
                            </g>
                        );
                    })}
                </svg>
                {hover != null && (
                    <div className="wlc__tip" style={{ left: `${tipLeftPct}%` }} role="status">
                        <div className="wlc__tip-title">Week {weeks[hover]}</div>
                        {readable.map((s) => (
                            <div key={s.key} className={`wlc__tip-row ${s.className}`}>
                                <span className="wlc__key" aria-hidden="true" />
                                <strong>{s.values[hover] == null ? '—' : format(s.values[hover]!)}</strong>
                                <span>{s.label}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            {showTable && (
                <table className="wlc__table">
                    <thead>
                        <tr>
                            <th>Week</th>
                            {readable.map((s) => (
                                <th key={s.key}>{s.label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {weeks.map((w, i) => (
                            <tr key={w}>
                                <td>Week {w}</td>
                                {readable.map((s) => (
                                    <td key={s.key}>{s.values[i] == null ? '—' : format(s.values[i]!)}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}
