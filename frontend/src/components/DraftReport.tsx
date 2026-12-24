import { Button, ShareFatIcon } from 'gymcord-design-system';
import { useMemo, useState } from 'react';
import type { Gymnast } from '../lib/api';
import { useClubHighs } from '../lib/clubHighs';
import { imageName, ordinal, shareImage } from '../lib/draftImage';
import type { DraftTeam } from '../lib/liveDraft';
import { EVENTS, EVENT_LONG, EVENT_SHORT, fmtScore } from '../lib/lineups';
import { drawTeamReport, teamReport, type Highlight } from '../lib/teamReport';
import { sideTeam } from '../lib/groups';
import { sidePotential } from '../lib/potential';
import { points, PotentialPicker, SidePotential, type PotentialChoice, type SideTeam } from './ScoringPotential';
import { useToast } from './Toast';
import { schoolLook } from './DraftTeamArt';
import { SchoolLogo } from './SchoolLogo';

const Medal = ({ rank }: { rank: number }) => <span className={`rep-medal rep-medal--${rank <= 3 ? rank : 'n'}`}>{ordinal(rank)}</span>;

/** What a team could score on each event, with the gymnasts whose scores count, in their school colors. */
export function DraftReport({ teams, roster, teamId, countScore, choice, sides, names, onOpen }: { choice: PotentialChoice; /** The two sides of a Versus league, yours first. Otherwise empty. */ sides: Side[]; /** What the shared image says at the top. */ names: { kicker?: string; league: string; team: string }; teams: DraftTeam[]; roster: (teamId: number) => Gymnast[]; teamId: number; countScore: number; onOpen: (g: Gymnast) => void }) {
    const clubHighs = useClubHighs();
    const report = useMemo(() => teamReport(new Map(teams.map((t) => [t.id, roster(t.id)])), teamId, countScore, clubHighs, { drafted: true, score: choice.by, season: choice.season }), [teams, roster, teamId, countScore, clubHighs, choice]);
    const { mine, total, by, highlights } = report;
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);

    async function share() {
        setBusy(true);
        try {
            const me = teams.find((t) => t.id === teamId)!;
            const image = await drawTeamReport(report, { kicker: names.kicker, leagueName: names.league, teamName: names.team, colors: [me.color1, me.color2] }, { named: true });
            await shareImage(image, imageName(names.team, 'draft'));
        } catch {
            toast('That image didn\u2019t save. Try again.', 'warning');
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Button variant="secondary" className="rep__share" icon={<ShareFatIcon size={18} />} disabled={busy} onClick={share}>
                Share
            </Button>
            <Highlights items={highlights} onOpen={onOpen} />
            <div className="rep">
                <div className="rep__top">
                    <h2 className="rep__total">
                        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                            <span className="rep__label">Scoring potential</span> <strong className="rep-num">{points(total.score)}</strong> {total.score > 0 && <Medal rank={total.rank} />}
                        </button>
                    </h2>
                    <PotentialPicker choice={choice} />
                </div>
                {open &&
                    EVENTS.map((e) => (
                        <section key={e} className="rep__event" aria-label={EVENT_LONG[e]}>
                            <div className="rep__head">
                                <span className="rep-ev">{EVENT_SHORT[e]}</span>
                                <span className="rep-num">{by[e].score > 0 ? by[e].score.toFixed(2) : '–'}</span>
                                <Medal rank={by[e].rank} />
                            </div>
                            <ol className="rep__names">
                                {mine.events[e].best.map((g) => (
                                    <li key={g.id}>
                                        <button type="button" className="rep__chip" style={schoolLook(g.team)} onClick={() => onOpen(g)}>
                                            <strong>{g.lastName}</strong>
                                            <span>{fmtScore(choice.scores(g)[e])}</span>
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    ))}
                {sides.length > 1 && <SideReport sides={sides} countScore={countScore} choice={choice} />}
            </div>
        </>
    );
}

interface Side {
    id: number;
    name: string;
    teams: SideTeam[];
}

/** Your side next to the other one. Opens to its teams and events. */
function SideReport({ sides, countScore, choice }: { sides: Side[]; countScore: number; choice: PotentialChoice }) {
    const [open, setOpen] = useState(false);
    const [mine, theirs] = sides.map((x) => ({ name: sideTeam(x.name), total: sidePotential(x.teams.map((t) => t.roster), countScore, choice.scores).total }));
    const gap = Math.abs(mine.total - theirs.total).toFixed(2);
    return (
        <section className="rep__side" aria-label="Your side">
            <h2 className="rep__total">
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                    <span className="rep__label">{mine.name}, your side</span> <strong className="rep-num">{points(mine.total)}</strong>
                </button>
            </h2>
            <p>{gap === '0.00' ? `Even with ${theirs.name}.` : mine.total > theirs.total ? `Ahead of ${theirs.name} by ${gap}.` : `${theirs.name} is ahead by ${gap}.`}</p>
            {open && <SidePotential name={mine.name} teams={sides[0].teams} countScore={countScore} choice={choice} />}
        </section>
    );
}

function Highlights({ items, onOpen }: { items: Highlight[]; onOpen: (g: Gymnast) => void }) {
    return (
        <ul className="hl" aria-label="Team highlights">
            {items.map(({ label, name, detail, team, rank, gymnast }) => {
                const inside = (
                    <>
                        <span className="hl__label">{label}</span>
                        <strong className="hl__name">{name}</strong>
                        <span className="hl__detail">{detail}</span>
                        <span className="hl__mark">
                            {rank && <Medal rank={rank} />}
                            {team && <SchoolLogo team={team} size={32} />}
                        </span>
                    </>
                );
                const look = team && schoolLook(team);
                return (
                    <li key={label}>
                        {gymnast ? (
                            <button type="button" className="hl__tile" style={look} onClick={() => onOpen(gymnast)}>
                                {inside}
                            </button>
                        ) : (
                            <div className="hl__tile" style={look}>
                                {inside}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
