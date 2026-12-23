import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TrophyIcon } from 'gymcord-design-system';
import { TeamBadge } from './TeamBadge';
import { fmtScore, ordinal } from '../lib/lineups';
import { GroupRow } from '../lib/groups';
import '../styles/groups.css';

export type BoardView = 'groups' | 'all';

export function ViewToggle({ value, onChange, options }: { value: string; onChange: (v: any) => void; options: [string, string][] }) {
    return (
        <div className="pill-toggle gr-toggle" role="group" aria-label="Show">
            {options.map(([v, label]) => (
                <button key={v} type="button" className={value === v ? 'active' : ''} aria-pressed={value === v} onClick={() => onChange(v)}>{label}</button>
            ))}
        </div>
    );
}

/** The two sides' score, in place of the "your place" numbers. Your side is on the left. */
export function VersusScore({ rows, mine, week, wins, state, practice }: { rows: GroupRow[]; mine: number | null; week: number; wins: Map<number, number>; state: 'live' | 'final' | 'over'; practice: boolean }) {
    const [a, b] = [...rows].sort((x, y) => (x.group.id === mine ? -1 : y.group.id === mine ? 1 : x.group.id - y.group.id));
    const gap = Math.abs(a.total - b.total);
    // In the practice week the big numbers already are that week's.
    const lines: [string, number, number, (n: number) => string][] = practice
        ? []
        : [
              [`Week ${week}`, a.week, b.week, fmtScore],
              ['Weeks won', wins.get(a.group.id) ?? 0, wins.get(b.group.id) ?? 0, String]
          ];
    const side = (r: GroupRow, right?: boolean) => {
        const ahead = r.behind === 0 && gap > 0;
        return (
            <div className={`gr-vs__side${right ? ' gr-vs__side--r' : ''}${ahead ? ' is-ahead' : ''}`}>
                <span className="gr-vs__name">
                    <TeamBadge color1={r.group.color1} color2={r.group.color2} size="sm" />
                    <span>{r.group.name}</span>
                </span>
                <span className="gr-vs__total lb-num">{fmtScore(r.total)}</span>
                <span className="gr-vs__note">
                    {r.group.id === mine && <span className="lb-you">Your side</span>}
                    {ahead && (
                        <span>
                            {state === 'over' ? 'Won the season' : state === 'live' ? 'Leading' : 'Ahead'} by <span className="lb-num">{fmtScore(gap)}</span>
                        </span>
                    )}
                </span>
            </div>
        );
    };
    return (
        <div className="gr-vs">
            {side(a)}
            <span className="gr-vs__v" aria-hidden="true">
                vs
            </span>
            {side(b, true)}
            {lines.length > 0 && (
                <dl className="gr-vs__lines">
                    {lines.map(([label, x, y, f]) => (
                        <div key={label}>
                            <dd className={`lb-num${x > y ? ' is-ahead' : ''}`}>{f(x)}</dd>
                            <dt>{label}</dt>
                            <dd className={`lb-num${y > x ? ' is-ahead' : ''}`}>{f(y)}</dd>
                        </div>
                    ))}
                </dl>
            )}
        </div>
    );
}

export function SidesList({ rows, me, week, practice, href, removed }: { rows: GroupRow[]; me: number; week: number; practice: boolean; href: (id: number) => string; removed: (id: number) => boolean }) {
    return (
        <div className="gr-sides">
            {rows.map((r) => (
                <section key={r.group.id} className="gr-side">
                    <header>
                        <h2><TeamBadge color1={r.group.color1} color2={r.group.color2} size="sm" />{r.group.name}</h2>
                        <span className="lb-num">{fmtScore(r.total)}</span>
                    </header>
                    <ol>
                        {r.members.map((m, i) => (
                            <li key={m.team.memberId} className={m.team.memberId === me ? 'is-you' : undefined}>
                                <Link to={href(m.team.memberId)}>
                                    <span className="gr-n">{i + 1}</span>
                                    <TeamBadge color1={m.team.color1} color2={m.team.color2} size="sm" />
                                    <span className="gr-who">
                                        <span className="gr-who__name">{m.team.teamName}{m.team.memberId === me && <span className="lb-you">You</span>}{removed(m.team.memberId) && <span className="lb-you">Removed</span>}</span>
                                        <span className="gr-who__sub">{m.team.ownerName}{!practice && <> · Week {week} <span className="lb-num">{fmtScore(m.week?.total ?? 0)}</span></>}</span>
                                    </span>
                                    <span className="lb-num gr-pts">{fmtScore(m.total)}</span>
                                </Link>
                            </li>
                        ))}
                    </ol>
                </section>
            ))}
        </div>
    );
}

export function PairsList({ rows, me, week, href, removed, move, mark }: { rows: GroupRow[]; me: number; week: number; href: (id: number) => string; removed: (id: number) => boolean; move: (r: GroupRow) => ReactNode; mark: (rank: number) => ReactNode }) {
    return (
        <div className="gr-pairs">
            <div className="gr-pairs__head" aria-hidden="true"><span>Rank</span><span>Pair</span><span>Week {week}</span><span>Season</span><span>Pair total</span><span>Change</span></div>
            <ol>
                {rows.map((r) => {
                    const mine = r.members.some((m) => m.team.memberId === me);
                    return (
                        <li key={r.group.id} className={`gr-pair${mine ? ' is-you' : ''}`}>
                            <span className="gr-pair__rank">{mark(r.rank)}</span>
                            <div className="gr-pair__two">
                                {r.members.map((m) => (
                                    <Link key={m.team.memberId} to={href(m.team.memberId)}>
                                        <TeamBadge color1={m.team.color1} color2={m.team.color2} size="sm" />
                                        <span className="gr-who">
                                            <span className="gr-who__name">{m.team.teamName}{m.team.memberId === me && <span className="lb-you">You</span>}{removed(m.team.memberId) && <span className="lb-you">Removed</span>}</span>
                                            <span className="gr-who__sub">{m.team.ownerName}</span>
                                        </span>
                                        <span className="lb-num gr-pair__wk">{fmtScore(m.week?.total ?? 0)}</span>
                                        <span className="lb-num gr-pair__own">{fmtScore(m.total)}</span>
                                    </Link>
                                ))}
                            </div>
                            <span className="gr-pair__total"><span className="lb-num">{fmtScore(r.total)}</span><span className="gr-pair__wktotal">Week {week} <span className="lb-num">{fmtScore(r.week)}</span></span></span>
                            <span className="gr-pair__move">{move(r)}</span>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

/** Who won the week, or the season once it's over. */
export function PairsTop({ rows, week, season, live }: { rows: GroupRow[]; week: number; season: number | null; live: boolean }) {
    const top = season ? rows[0] : [...rows].sort((x, y) => y.week - x.week)[0];
    const score = season ? top.total : top.week;
    if (score === 0) return null;
    return (
        <div className="lb-board__top">
            <TrophyIcon size={18} />
            <span>
                <strong>{top.members.map((m) => m.team.teamName).join(' and ')}</strong> {season ? `won the ${season} season` : `${live ? 'lead' : 'won'} Week ${week}`} with{' '}
                <span className="lb-num">{fmtScore(score)}</span>
            </span>
        </div>
    );
}

export function YourPlaces({ row, side }: { row: { rank: number }; side: { place: number; name: string } }) {
    return <p className="gr-places">You’re <strong>{ordinal(row.rank)}</strong> in the league and <strong>{ordinal(side.place)}</strong> on {side.name}.</p>;
}
