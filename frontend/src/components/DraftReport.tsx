import { Button, ShareFatIcon } from 'gymcord-design-system';
import { useMemo, useState } from 'react';
import type { Gymnast } from '../lib/api';
import { useClubHighs } from '../lib/clubHighs';
import { imageName, ordinal, shareImage } from '../lib/draftImage';
import type { DraftTeam } from '../lib/liveDraft';
import { EVENTS, EVENT_LONG, EVENT_SHORT, fmtScore } from '../lib/lineups';
import { drawTeamReport, teamReport, type Highlight } from '../lib/teamReport';
import { useToast } from './Toast';
import { schoolLook } from './DraftTeamArt';
import { SchoolLogo } from './SchoolLogo';

const Medal = ({ rank }: { rank: number }) => <span className={`rep-medal rep-medal--${rank <= 3 ? rank : 'n'}`}>{ordinal(rank)}</span>;

/** What a team could score on each event, with the gymnasts whose averages count, in their school colors. */
export function DraftReport({ teams, roster, teamId, countScore, names, onOpen }: { /** What the shared image says at the top. */ names: { kicker?: string; league: string; team: string }; teams: DraftTeam[]; roster: (teamId: number) => Gymnast[]; teamId: number; countScore: number; onOpen: (g: Gymnast) => void }) {
    const clubHighs = useClubHighs();
    const report = useMemo(() => teamReport(new Map(teams.map((t) => [t.id, roster(t.id)])), teamId, countScore, clubHighs, { drafted: true }), [teams, roster, teamId, countScore, clubHighs]);
    const { mine, total, by, highlights } = report;
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);

    async function share() {
        setBusy(true);
        try {
            const me = teams.find((t) => t.id === teamId)!;
            const image = await drawTeamReport(report, { kicker: names.kicker, leagueName: names.league, teamName: names.team, colors: [me.color1, me.color2] });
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
                <h2 className="rep__total">
                    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                        <span className="rep__label">Scoring potential</span> <strong className="rep-num">{total.score.toFixed(2)}</strong> <Medal rank={total.rank} />
                    </button>
                </h2>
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
                                            <span>{fmtScore(g.eventAverages[e])}</span>
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    ))}
            </div>
        </>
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
