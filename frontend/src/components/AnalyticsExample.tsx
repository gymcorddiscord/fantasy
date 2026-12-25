import { ReactNode, useMemo, useState } from 'react';
import type { League } from '../lib/api';
import { leagueGroups } from '../lib/groups';
import type { LeagueTeam, TeamWeek } from '../lib/standings';
import { EVENT_LONG, EVENTS, fmtScore } from '../lib/lineups';
import { trendOf } from '../lib/trend';
import { CardTitle, GroupAnalytics, GroupGymnast } from './GroupAnalytics';
import { ViewToggle } from './GroupBoard';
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
            <CardTitle example>{title}</CardTitle>
            {children}
        </section>
    );
}

// For Versus and Duel: the rest of a league of 8. Each number moves the league's scores up or down for one week.
const OTHERS: [string, string, string, string, number[]][] = [
    ['Chalk Talk', 'Robin', '#fb923c', '#fbbf24', [0.05, 0.15, -0.05, 0.2, 0.1, 0.25]],
    ['Flip Side', 'Jules', '#34d399', '#3b82f6', [0.2, 0.1, 0.15, 0.1, 0.2, 0.15]],
    ['Beam Me Up', 'Quinn', '#8b5cf6', '#f472b6', [0.15, -0.1, 0.1, 0.05, -0.05, 0.05]],
    ['Perfect Tens', 'Alex', '#facc15', '#52525b', [-0.1, 0.05, -0.15, 0.05, 0.1, 0]],
    ['Bars and Stripes', 'Kit', '#1d4ed8', '#ef4444', [0.1, 0.2, 0.2, -0.05, 0.05, 0.1]],
    ['No Deductions', 'Max', '#ec4899', '#0ea5e9', [0, -0.05, 0.05, 0.1, -0.1, 0.05]],
    ['The Sticks', 'Wren', '#16a34a', '#e4e4e7', [-0.15, 0, -0.1, 0.05, 0, -0.1]]
];
const TEAMS = [['Stuck Landings', 'Sam', '#22d3ee', '#8b5cf6'], ...OTHERS] as [string, string, string, string][];
const SCORES = [YOU, ...OTHERS.map((o) => LEAGUE.map((week, w) => week.map((s) => s + o[4][w])))];
const teamWeek = ([vault, bars, beam, floor]: number[]): TeamWeek => ({ total: vault + bars + beam + floor, byEvent: { vault, bars, beam, floor }, dropped: 0, counted: 20, scored: 20, selections: 20 });
const TEAM_WEEKS = new Map(SCORES.map((weeks, i) => [i + 1, new Map(weeks.map((s, w) => [w + 1, teamWeek(s)]))]));
/** Your partner's gymnasts, or your side's others: name, whose, scores counted, points. */
const THEIRS: [string, number, number, number][] = [
    ['Rory Release', 2, 21, 207.425],
    ['Kip Handstand', 2, 16, 157.6],
    ['Layla Layout', 3, 20, 196.975],
    ['Tess Tuck', 5, 17, 167.35]
];

/** The made-up league, played as this one is. */
function groupExample({ format, placedBy }: League) {
    const versus = format === 'versus';
    const teams = TEAMS.map(([teamName, ownerName, color1, color2], i): LeagueTeam => ({
        memberId: i + 1, userId: '', teamName, ownerName, color1, color2, draftPosition: i + 1, ask: null,
        group: versus ? (i === 0 || i === 1 || i === 2 || i === 4 ? 1 : 2) : Math.floor(i / 2) + 1
    }));
    const g = leagueGroups({ format, placedBy, sideNames: ['Sun', 'Moon'] }, teams);
    const gymnasts = [...GYMNASTS.map(([name, counted, points]) => ({ name, memberId: 1, counted, points })), ...THEIRS.map(([name, memberId, counted, points]) => ({ name, memberId, counted, points }))]
        .filter((x) => g.of[x.memberId] === g.of[1])
        .sort((a, b) => b.points - a.points)
        .slice(0, 6)
        .map((x, i): GroupGymnast => ({ ...x, id: i, team: null }));
    return { g, teams, gymnasts };
}

/** What Analytics looks like once there are scores. A picture: only You or Your pair (or side) can be tapped. */
export function AnalyticsExample({ league }: { league: League }) {
    const { practiceAndDrop, format } = league;
    const group = useMemo(() => (format === 'solo' ? null : groupExample(league)), [league, format]);
    const [who, setWho] = useState<'you' | 'group'>('group');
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
            {group && (
                <ViewToggle
                    value={who}
                    onChange={setWho}
                    options={[
                        ['you', 'You'],
                        ['group', format === 'versus' ? 'Your side' : 'Your pair']
                    ]}
                />
            )}
            {/* React 18 doesn't know inert, so it goes in as a plain attribute. */}
            <div className="an-ex__page" {...{ inert: '' }}>
                {group && who === 'group' ? (
                    <GroupAnalytics g={group.g} league={{ firstWeek: 1, practiceAndDrop }} teams={group.teams} weeks={TEAM_WEEKS} week={WEEKS.length} season={0} live={false} me={1} example={group.gymnasts} />
                ) : (
                    <>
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
                    </>
                )}
            </div>
        </section>
    );
}
