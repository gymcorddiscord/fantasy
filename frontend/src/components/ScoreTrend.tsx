import { useEffect, useRef, useState } from 'react';
import { trendWord, type EventSummary, type SeasonScores } from '../lib/gymnastScores';
import { EVENT_LONG, EVENT_SHORT, Event, fmtScore } from '../lib/lineups';
import { formatShortDate } from '../lib/season';
import { Score } from './ScoreList';

const ROW = 60;
const PAD = { l: 36, r: 12, t: 8, b: 8 };

/** Every score as a line per event, all on one scale so events compare fairly. Tap or drag to pick a meet. */
export function ScoreTrend({ stats, summaries }: { stats: SeasonScores; summaries: (EventSummary & { event: Event })[] }) {
    const meets = [...stats.meets].reverse();
    const [at, setAt] = useState(meets.length - 1);
    const box = useRef<HTMLDivElement>(null);
    const [W, setW] = useState(260);
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const every = summaries.flatMap((s) => s.scores);
    const lo = Math.min(Math.floor(Math.min(...every) * 10 + 1e-6) / 10, 9.8);
    const hi = Math.max(Math.ceil(Math.max(...every) * 10 - 1e-6) / 10, lo + 0.1);
    const time = meets.map((m, i) => (m.date ? Date.parse(m.date) : i));
    const span = time[time.length - 1] - time[0] || 1;
    const x = (i: number) => PAD.l + ((time[i] - time[0]) / span) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (ROW - PAD.t - PAD.b);
    const pick = (clientX: number) => {
        const px = clientX - box.current!.getBoundingClientRect().left;
        setAt(meets.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0));
    };
    const m = meets[at];
    // A month that starts near the right edge moves left to fit.
    const monthX = (i: number) => Math.min(x(i), W - 26);
    const months = meets.flatMap((d, i) => (d.date && d.date.slice(0, 7) !== meets[i - 1]?.date?.slice(0, 7) ? [{ i, name: new Date(`${d.date}T12:00`).toLocaleDateString('en-US', { month: 'short' }) }] : []))
        .filter((t, k, all) => !all[k + 1] || monthX(all[k + 1].i) - monthX(t.i) > 28);
    return (
        <div className="strend">
            <div className="strend__head">
                <p className="strend__meet" aria-live="polite">
                    <span className="gsheet__date">{m.date ? formatShortDate(m.date) : 'No date'}</span> {m.meet && <span className="gsheet__meet">{m.meet}</span>}
                </p>
                <button type="button" aria-label="Earlier meet" disabled={at === 0} onClick={() => setAt(at - 1)}><Arrow /></button>
                <button type="button" aria-label="Later meet" disabled={at === meets.length - 1} onClick={() => setAt(at + 1)}><Arrow flip /></button>
            </div>
            <div className="strend__body">
                <div className="strend__names">{summaries.map((s) => <span key={s.event} title={EVENT_LONG[s.event]}>{EVENT_SHORT[s.event]}</span>)}</div>
                <div
                    className="strend__plot" ref={box} role="slider" tabIndex={0} aria-label="Meet" aria-valuemin={1} aria-valuemax={meets.length} aria-valuenow={at + 1}
                    aria-valuetext={`${m.date ? formatShortDate(m.date) : ''} ${m.meet ?? ''}: ${summaries.map((s) => `${EVENT_LONG[s.event]} ${m.scores[s.event] == null ? 'no score' : fmtScore(m.scores[s.event])}`).join(', ')}`}
                    onPointerDown={(e) => pick(e.clientX)}
                    onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && pick(e.clientX)}
                    onKeyDown={(e) => {
                        const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
                        if (!step) return;
                        e.preventDefault();
                        setAt(Math.min(Math.max(at + step, 0), meets.length - 1));
                    }}
                >
                    <svg width={W} height={ROW * summaries.length + 20} aria-hidden="true">
                        <line className="strend__cross" x1={x(at)} x2={x(at)} y1={0} y2={ROW * summaries.length} />
                        {summaries.map((s, k) => {
                            const pts = meets.flatMap((d, i) => (d.scores[s.event] == null ? [] : [{ i, v: d.scores[s.event]! }]));
                            return (
                                <g key={s.event} transform={`translate(0 ${k * ROW})`}>
                                    {[hi, lo].map((t) => (
                                        <g key={t}>
                                            <line className="strend__grid" x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
                                            {k === 0 && <text className="strend__tick" x={PAD.l - 8} y={y(t)} dy="0.35em" textAnchor="end">{t.toFixed(1)}</text>}
                                        </g>
                                    ))}
                                    <g className="strend__draw">
                                        {pts.slice(1).map((p, n) => (
                                            <line key={p.i} className={p.i - pts[n].i > 1 ? 'strend__line strend__line--gap' : 'strend__line'} x1={x(pts[n].i)} y1={y(pts[n].v)} x2={x(p.i)} y2={y(p.v)} />
                                        ))}
                                        {pts.map((p) => <circle key={p.i} className={p.i === at ? 'strend__dot strend__dot--on' : 'strend__dot'} cx={x(p.i)} cy={y(p.v)} r={p.i === at ? 5 : 2.5} />)}
                                    </g>
                                </g>
                            );
                        })}
                        {months.map((t) => <text key={t.i} className="strend__tick" x={monthX(t.i)} y={ROW * summaries.length + 14} textAnchor="start">{t.name}</text>)}
                    </svg>
                </div>
                <div className="strend__values">
                    {summaries.map((s) => {
                        const word = trendWord(stats.meets, s.event);
                        return <div key={s.event}><span><Score value={m.scores[s.event]} /></span>{word && <small>{word}</small>}</div>;
                    })}
                </div>
            </div>
        </div>
    );
}

const Arrow = ({ flip = false }: { flip?: boolean }) => (
    <svg width="18" height="18" viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}>
        <polyline points="160 208 80 128 160 48" />
    </svg>
);
