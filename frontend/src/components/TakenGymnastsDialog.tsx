import { Dialog } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { DraftListPaste } from './DraftListPaste';

/** Paste who's already been drafted, to leave them out of Gymnast stats. */
export function TakenGymnastsDialog({
    gymnasts,
    taken,
    onAdd,
    onPutBack,
    onClear,
    onClose
}: {
    gymnasts: Gymnast[];
    taken: ReadonlySet<number>;
    onAdd: (gymnasts: Gymnast[]) => void;
    onPutBack: (gymnast: Gymnast) => void;
    onClear: () => void;
    onClose: () => void;
}) {
    const hidden = gymnasts.filter((g) => taken.has(g.id)).sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    return (
        <Dialog open onClose={onClose} title="Hide taken gymnasts">
            <div className="tg">
                <p className="tg__intro">Drafting somewhere else? Paste the gymnasts who are already taken and they’ll be left out of Gymnast stats on this device.</p>
                <DraftListPaste
                    onList={taken}
                    poolLimit={null}
                    onAdd={onAdd}
                    words={{ placeholder: 'Paste names here', already: 'already hidden', add: (n) => `Hide ${n} ${n === 1 ? 'gymnast' : 'gymnasts'}` }}
                />
                {hidden.length > 0 && (
                    <section className="tg__hidden">
                        <div className="tg__head">
                            <h3>Hidden now ({hidden.length})</h3>
                            <button type="button" className="dl-link" onClick={onClear}>
                                Show everyone again
                            </button>
                        </div>
                        <ul>
                            {hidden.map((g) => (
                                <li key={g.id}>
                                    <span>
                                        {g.firstName} {g.lastName} · {g.team.shortName}
                                    </span>
                                    <button type="button" className="dl-link" aria-label={`Put back ${g.firstName} ${g.lastName}`} onClick={() => onPutBack(g)}>
                                        Put back
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </Dialog>
    );
}
