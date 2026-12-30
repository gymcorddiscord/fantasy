import { Link } from 'react-router-dom';
import type { LeagueMembership } from '../lib/api';
import type { AliasPool } from '../lib/aliases';
import '../styles/aliases.css';

/** On the Draft tab of a league with aliases. For the host, the way to their page of aliases. For players, only what the draft still waits for. */
export function AliasCard({ membership, pool }: { membership: LeagueMembership; pool: AliasPool }) {
    const host = membership.league.commissionerId === membership.userId;
    const n = pool.aliases.length;
    // How many it takes in all is on the host's own page, for every open spot. This counts the teams that joined.
    const few = pool.waitsFor?.startsWith('The draft needs') && pool.waitsFor.includes('aliases');
    if (!host && !pool.waitsFor) return null;
    return (
        <section className="tr-card al-draft">
            <div className="tr-card__head">
                <h2>Aliases</h2>
                {host && (
                    <Link to={`/leagues/${membership.id}/aliases`} className={`gds-button gds-button--${pool.waitsFor ? 'primary' : 'secondary'}`}>
                        {n === 0 ? 'Add aliases' : 'See aliases'}
                    </Link>
                )}
            </div>
            <p className="al-card-text">{!pool.waitsFor ? `${n} aliases, ready for the draft.` : !host ? pool.waitsFor : few ? (n === 0 ? 'Add them before the draft starts.' : `${n} so far. Add the rest before the draft starts.`) : pool.waitsFor.replace('The league host has to', 'You have to')}</p>
        </section>
    );
}
