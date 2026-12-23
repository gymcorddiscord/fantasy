import { ReactNode } from 'react';
import { EVENT_LONG, EVENTS, fmtScore } from '../lib/lineups';
import { trendOf } from '../lib/trend';
import { WeekLineChart } from './WeekLineChart';

// Everything here is made up, and stays in this file. Real and sample scores never come through it.
/** Vault, bars, beam and floor, Weeks 1 to 6. */
const YOU = [
    [48.725, 48.65, 48.4, 49.075],
    [48.9, 48.8, 48.55, 49.175],
    [48.85, 48.725, 48.475, 49.1],
    [49.05, 48.95, 48.8, 49.225],
    [49.1, 49.025, 48.875, 49.3],
    [49.15, 49.1, 48.95, 49.375]
];
const LEAGUE = [
    [48.65, 48.4, 48.6, 48.8],
    [48.8, 48.55, 48.7, 48.95],
    [48.875, 48.65, 48.75, 49.05],
    [48.8, 48.6, 48.75, 49.0],
    [48.95, 48.75, 48.85, 49.1],
    [48.925, 48.7, 48.85, 49.075]
];
const GYMNASTS: [string, number, number][] = [
    ['Stella Stuck', 23, 227.35],
    ['Flora Pass', 18, 177.625],
    ['Val Twist', 14, 137.9],
    ['Bea Mount', 11, 108.075],
    ['Dee Dismount', 6, 58.95]
];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const WEEKS = YOU.map((_, i) => i + 1);

function Card({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="an-card">
            <div className="an-ex__title">
                <h3 className="an-h2">{title}</h3>
                <span className="an-ex__tag">Example</span>
            </div>
            {children}
        </section>
    );
}

/** What Analytics looks like once there are scores. A picture: nothing in it can be tapped. */
export function AnalyticsExample({ practiceAndDrop }: { practiceAndDrop: boolean }) {
    const you = YOU.map(sum);
    const counting = you.slice(1);
    const total = practiceAndDrop ? sum(counting) - Math.min(...counting) : sum(you);
    const tiles = [
        ['Place', '2nd', 'of 8'],
        ['Season total', fmtScore(total), '0.725 behind 1st'],
        ['Average week', fmtScore(sum(you) / you.length), `best: Week 6, ${fmtScore(you[5])}`],
        ['Best possible score reached', '99.1%', '10.675 points in the dungeon']
    ];
    return (
        <section className="an-ex" aria-labelledby="an-ex-title">
            <div className="an-ex__head">
                <h2 id="an-ex-title">What you’ll see after Week 1 data is in</h2>
                <p>This is an example. The names and scores are made up.</p>
            </div>
            {/* React 18 doesn't know inert, so it goes in as a plain attribute. */}
            <div className="an-ex__page" {...{ inert: '' }}>
                <div className="an-tiles">
                    {tiles.map(([label, value, note]) => (
                        <div key={label} className="an-tile">
                            <span className="an-tile__label">{label}</span>
                            <span className="an-tile__value">{value}</span>
                            <span className="an-tile__sub">{note}</span>
                        </div>
                    ))}
                </div>
                <Card title="Week by week">
                    <WeekLineChart
                        weeks={WEEKS}
                        series={[
                            { key: 'you', label: 'You', className: 'wlc-s1', values: you },
                            { key: 'avg', label: 'League avg', className: 'wlc-s2', values: LEAGUE.map(sum) },
                            { key: 'trend', label: 'Your trend', className: 'wlc-s1', values: trendOf(you)!.values, guide: true }
                        ]}
                    />
                </Card>
                <div className="an-two">
                    <Card title="By event">
                        <ul className="an-events">
                            {EVENTS.map((e, i) => {
                                const mine = sum(YOU.map((w) => w[i]));
                                const d = mine - sum(LEAGUE.map((w) => w[i]));
                                return (
                                    <li key={e}>
                                        <div className="an-events__row">
                                            <span className="an-events__name">{EVENT_LONG[e]}</span>
                                            <span className="an-events__val">{fmtScore(mine)}</span>
                                            <span className="an-delta">
                                                {fmtScore(Math.abs(d))} {d >= 0 ? 'above' : 'below'} average
                                            </span>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                    <Card title="Who scores your points">
                        <ol className="an-contrib">
                            {GYMNASTS.map(([name, counted, points]) => (
                                <li key={name}>
                                    <span className="an-contrib__name">
                                        <span className="an-contrib__who">{name}</span>
                                        <span className="an-fine">{counted} scores counted</span>
                                    </span>
                                    <span className="an-contrib__bar">
                                        <span style={{ width: `${(points / GYMNASTS[0][2]) * 100}%` }} />
                                    </span>
                                    <span className="an-contrib__pts">{fmtScore(points)}</span>
                                </li>
                            ))}
                        </ol>
                    </Card>
                </div>
            </div>
        </section>
    );
}
