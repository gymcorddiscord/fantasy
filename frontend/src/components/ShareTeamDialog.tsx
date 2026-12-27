import { useEffect, useRef, useState } from 'react';
import { api, type Gymnast } from '../lib/api';
import { loadClubHighs } from '../lib/clubHighs';
import { freshmenOnly, type PoolLimit } from '../lib/draftPool';
import { imageName, ordinal } from '../lib/draftImage';
import { POTENTIAL_SCORES, onlyClubHigh, potentialScores, type PotentialScore } from '../lib/potential';
import { needsSeasonStats } from '../lib/poolStats';
import { markTipSeen } from '../lib/seenTips';
import { drawTeamReport, teamReport } from '../lib/teamReport';
import { ShareImageDialog } from './ShareImageDialog';
import { useToast } from './Toast';
import '../styles/roster.css';

const SHOW = { club: 'Count freshmen’s Level 10 highs', highlights: 'Highlights', ranks: 'League ranks', rest: 'Rest of the team' };
type Show = keyof typeof SHOW;
const STYLES = { events: 'By event', roster: 'Roster' };
type Style = keyof typeof STYLES;

export type Rosters = ReadonlyMap<number, Gymnast[]>;

export interface ShareTeamProps {
    team: { id: number; name: string; color1: string | null; color2: string | null };
    leagueName: string;
    /** Above the league's name. */
    kicker?: string;
    poolLimit: PoolLimit;
    countScore: number;
    /** Every team's gymnasts, by team id. */
    rosters: () => Rosters | Promise<Rosters>;
    /** Right after a draft, gymnasts are picks. */
    drafted?: boolean;
    /** The scores to start with. */
    startWith?: PotentialScore;
    onClose: () => void;
}

/** A picture of a team, to see and change before sending it anywhere. Share team stats and the finished live draft both use it, so they offer the same choices. */
export function ShareTeamDialog({ team, leagueName, kicker, poolLimit, countScore, rosters: getRosters, drafted, startWith, onClose }: ShareTeamProps) {
    const toast = useToast();
    // Found it without the tip.
    useEffect(() => markTipSeen('share-team'), []);
    const [style, setStyle] = useState<Style>('events');
    const [score, setScore] = useState<PotentialScore | null>(startWith ?? null);
    const [scoreChoices, setScoreChoices] = useState<PotentialScore[]>([]);
    const [show, setShow] = useState<Record<Show, boolean>>({ club: false, highlights: true, ranks: true, rest: false });
    const [potential, setPotential] = useState('');
    /** What can be shown or left out: only what changes something for this team. */
    const [choices, setChoices] = useState<Show[] | null>(null);
    const loaded = useRef<Promise<[Rosters, Awaited<ReturnType<typeof loadClubHighs>>]> | null>(null);

    const load = () => {
        const highs = loadClubHighs();
        // Elsewhere they only add a highlight, so the picture can do without them.
        loaded.current ??= Promise.all([getRosters(), freshmenOnly(poolLimit) ? highs : highs.catch(() => new Map())]);
        // A failed load must not be remembered, or trying again would fail too.
        loaded.current.catch(() => (loaded.current = null));
        return loaded.current;
    };

    const draw = async () => {
        const [rosters, clubHighs] = await load();
        if (!rosters.has(team.id)) {
            toast('Your roster is empty, so there’s no picture yet.', 'info');
            onClose();
        }
        const offered = potentialScores(poolLimit, [...rosters.values()].flat());
        const by = score && offered.includes(score) ? score : offered[0];
        setScoreChoices(offered);
        const season = needsSeasonStats(by) ? await api.allScoreMetrics() : null;
        const report = teamReport(rosters, team.id, countScore, clubHighs, { drafted, ranks: show.ranks && style === 'events', score: by, season, addClubHighs: show.club });
        const { total, ranked } = report;
        const club: Show[] = by !== 'club' && rosters.get(team.id)?.some((g) => g.injuryStatus !== 'long_term' && onlyClubHigh(g, clubHighs)) ? ['club'] : [];
        // A team without scores has nothing to rank or highlight, unless club highs give it some.
        setChoices([...club, ...(report.unscored.length > 0 ? [] : rosters.size > 1 ? (['highlights', 'ranks', 'rest'] as const) : (['highlights', 'rest'] as const))]);
        const names = style === 'roster' ? `${rosters.get(team.id)?.length ?? 0} gymnasts with their schools, ` : '';
        setPotential(names + (total.score > 0 ? `scoring potential ${POTENTIAL_SCORES[by].by}${report.fromClub.size > 0 ? ' and Level 10 high' : ''} ${total.score.toFixed(2)}${ranked ? `, ${ordinal(total.rank)} in the league` : ''}` : 'no scoring potential yet'));
        return drawTeamReport(
            report,
            { kicker, leagueName, teamName: team.name, colors: [team.color1, team.color2] },
            { named: true, highlights: show.highlights, roster: show.rest ? rosters.get(team.id) : undefined, names: style === 'roster' ? rosters.get(team.id) : undefined }
        );
    };

    const options = choices && (
        <div className="so">
            <div className="pill-toggle so__pick" role="group" aria-label="Kind of picture">
                {(Object.keys(STYLES) as Style[]).map((s) => (
                    <button key={s} type="button" className={s === style ? 'active' : ''} aria-pressed={s === style} onClick={() => setStyle(s)}>
                        {STYLES[s]}
                    </button>
                ))}
            </div>
            {/* With only one kind of score, the picture says which. */}
            {choices.length > 0 && scoreChoices.length > 1 && (
                <>
                    <p className="so__label" id="so-score">
                        Scoring potential by
                    </p>
                    <div className="pill-toggle so__pick" role="group" aria-labelledby="so-score">
                        {scoreChoices.map((s) => {
                            const on = s === (score && scoreChoices.includes(score) ? score : scoreChoices[0]);
                            const { label, short } = POTENTIAL_SCORES[s];
                            return (
                                <button key={s} type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={() => setScore(s)}>
                                    {short ?? label}
                                </button>
                            );
                        })}
                    </div>
                </>
            )}
            {/* The roster picture has none of the others. They keep their room, so the pop-up doesn't jump. */}
            {choices.map((c) => (
                <button key={c} type="button" role="switch" aria-checked={show[c]} className={`an-switch${c !== 'club' && style === 'roster' ? ' so__off' : ''}`} onClick={() => setShow({ ...show, [c]: !show[c] })}>
                    <span>{SHOW[c]}</span>
                    <span className="an-switch__track" aria-hidden="true" />
                </button>
            ))}
        </div>
    );

    return (
        <ShareImageDialog
            title="Share team stats"
            alt={`${team.name}: ${potential}.`}
            fileName={imageName(team.name, drafted ? 'draft' : 'roster')}
            draw={draw}
            drawKey={JSON.stringify([style, score, show])}
            options={options}
            onClose={onClose}
        />
    );
}
