import { useRef, useState } from 'react';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { loadClubHighs } from '../lib/clubHighs';
import { imageName, ordinal } from '../lib/draftImage';
import { POTENTIAL_SCORES, type PotentialScore } from '../lib/potential';
import { drawTeamReport, teamReport } from '../lib/teamReport';
import { ShareImageDialog } from './ShareImageDialog';
import { useToast } from './Toast';
import '../styles/roster.css';

const SHOW = { highlights: 'Highlights', ranks: 'League ranks', roster: 'Whole roster' };
type Show = keyof typeof SHOW;

export interface ShareRosterProps {
    membership: LeagueMembership;
    onClose: () => void;
}

type Rosters = Map<number, Gymnast[]>;

/** A picture of the team as it is now, in the look of the finished live draft's, to see and change before sending it anywhere. */
export function ShareRosterDialog({ membership, onClose }: ShareRosterProps) {
    const { league } = membership;
    const toast = useToast();
    const [score, setScore] = useState<PotentialScore>('average');
    const [show, setShow] = useState<Record<Show, boolean>>({ highlights: true, ranks: true, roster: false });
    const [potential, setPotential] = useState('');
    /** The choices that would change something for this team. None without college scores, and no ranks without other teams. */
    const [choices, setChoices] = useState<Show[] | null>(null);
    const loaded = useRef<Promise<[Rosters, Awaited<ReturnType<typeof loadClubHighs>>]> | null>(null);

    const load = () => {
        loaded.current ??= Promise.all([api.rostersInLeague(league.id), loadClubHighs().catch(() => new Map())]);
        // A failed load must not be remembered, or trying again would fail too.
        loaded.current.catch(() => (loaded.current = null));
        return loaded.current;
    };

    const draw = async () => {
        const [rosters, clubHighs] = await load();
        if (!rosters.has(membership.id)) {
            toast('Your roster is empty, so there’s no picture yet.', 'info');
            onClose();
        }
        if (choices === null && teamReport(rosters, membership.id, league.countScore, clubHighs).unscored.length === 0) setChoices(rosters.size > 1 ? ['highlights', 'ranks', 'roster'] : ['highlights', 'roster']);
        const season = score === 'high' ? await api.allScoreMetrics() : null;
        const report = teamReport(rosters, membership.id, league.countScore, clubHighs, { ranks: show.ranks, score, season });
        const { total, ranked } = report;
        setPotential(total.score > 0 ? `scoring potential ${POTENTIAL_SCORES[score].by} ${total.score.toFixed(2)}${ranked ? `, ${ordinal(total.rank)} in the league` : ''}` : 'no scoring potential yet');
        return drawTeamReport(
            report,
            { leagueName: league.name, teamName: membership.teamName, colors: [membership.teamColor1, membership.teamColor2] },
            { named: true, highlights: show.highlights, roster: show.roster ? rosters.get(membership.id) : undefined }
        );
    };

    const options = choices && (
        <div className="so">
            <p className="so__label" id="so-score">
                Scoring potential by
            </p>
            <div className="pill-toggle so__score" role="group" aria-labelledby="so-score">
                {(Object.keys(POTENTIAL_SCORES) as PotentialScore[]).map((s) => (
                    <button key={s} type="button" className={score === s ? 'active' : ''} aria-pressed={score === s} onClick={() => setScore(s)}>
                        {POTENTIAL_SCORES[s].label}
                    </button>
                ))}
            </div>
            {choices.map((c) => (
                <button key={c} type="button" role="switch" aria-checked={show[c]} className="an-switch" onClick={() => setShow({ ...show, [c]: !show[c] })}>
                    <span>{SHOW[c]}</span>
                    <span className="an-switch__track" aria-hidden="true" />
                </button>
            ))}
        </div>
    );

    return (
        <ShareImageDialog
            title="Share your team"
            alt={`${membership.teamName}: ${potential}.`}
            fileName={imageName(membership.teamName, 'roster')}
            draw={draw}
            drawKey={JSON.stringify([score, show])}
            options={options}
            onClose={onClose}
        />
    );
}
