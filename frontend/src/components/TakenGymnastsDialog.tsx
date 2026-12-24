import { useState } from 'react';
import { Dialog } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { PasteWords, usePasteList } from './DraftListPaste';

const WORDS: PasteWords = {
    placeholder: 'Paste names here',
    go: 'Hide these gymnasts',
    add: (n) => `Hide ${n} ${n === 1 ? 'gymnast' : 'gymnasts'}`,
    already: 'hidden',
    leaveTitle: 'Leave without hiding these gymnasts?',
    leaveBody: 'The names you pasted aren’t hidden yet.',
    leave: 'Leave'
};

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
    const [text, setText] = useState('');
    const paste = usePasteList({ text, setText, onList: taken, poolLimit: null, onAdd, onLeave: onClose, words: WORDS });
    if (paste.ask) return paste.ask;
    return (
        <Dialog open onClose={paste.leave} title="Hide taken gymnasts">
            <div className="tg">
                <p className="tg__intro">Drafting somewhere else? Paste the gymnasts who are already taken and they’ll be left out of Gymnast stats on this device.</p>
                {paste.body}
                <div className="dl-paste__foot">
                    {paste.main}
                    {paste.back}
                </div>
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
