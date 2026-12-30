import { CheckIcon } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { fillSpots, fitsOf, kindOf, type EveryTeam } from '../lib/everyTeam';
import { SchoolLogo } from './SchoolLogo';
import '../styles/every-team.css';

/** Who fills each spot every team must have. */
export function EveryTeamList({ et, team, onOpen }: { et: EveryTeam; team: Gymnast[]; onOpen: (g: Gymnast) => void }) {
    const by = fillSpots(team, (g) => fitsOf(et, g.id), et.kinds.length);
    return (
        <section className="et-list" aria-label="One of each">
            <h3>
                One of each{' '}
                <span className="tr-muted">
                    {by.size}/{et.kinds.length}
                </span>
            </h3>
            <ul>
                {et.kinds.map((id, i) => {
                    const g = by.get(i);
                    return (
                        <li key={id}>
                            <span className="et-list__mark">{g && <CheckIcon size={16} />}</span>
                            <span className="et-list__name">{kindOf(id).name}</span>
                            {g ? (
                                <button type="button" className="tr-linkish" onClick={() => onOpen(g)}>
                                    <SchoolLogo team={g.team} size={22} />
                                    <span>
                                        {g.firstName} {g.lastName}
                                    </span>
                                </button>
                            ) : (
                                <span className="tr-muted">
                                    <span aria-hidden="true">–</span>
                                    <span className="sr-only">Nobody yet</span>
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
            <p className="tr-fine">One gymnast fills one spot. The site moves her if that fills more spots.</p>
        </section>
    );
}
