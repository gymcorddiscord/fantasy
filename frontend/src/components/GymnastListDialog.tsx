import { useState } from 'react';
import { SegmentedToggle } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import type { Gymnast } from '../lib/api';
import { PasteWords, usePasteList } from './DraftListPaste';

/** See only the gymnasts on a list, or everyone but the ones on it. */
export type ListUse = 'only' | 'hide';

const many = (n: number) => `${n} ${n === 1 ? 'gymnast' : 'gymnasts'}`;

const look = (found: number, unsure: number) => `${many(found)} matched. ${unsure === 1 ? 'Check this name' : `Check these ${unsure} names`}.`;

const USES: Record<ListUse, { intro: string; now: (n: number) => string; takeOff: string; clear: string; words: PasteWords }> = {
    only: {
        intro: 'Paste names to see only those gymnasts. Your list is cleared when you close or reload the site.',
        now: (n) => `Your list (${n})`,
        takeOff: 'Remove',
        clear: 'Clear list',
        words: {
            placeholder: 'You can paste straight from a spreadsheet',
            go: 'Show these gymnasts',
            add: (n) => `Show ${many(n)}`,
            look,
            already: 'on your list',
            leaveTitle: 'Leave without using these names?',
            leaveBody: 'The names you pasted aren’t on your list yet.',
            leave: 'Leave'
        }
    },
    hide: {
        intro: 'Drafting somewhere else? Paste the gymnasts who are already taken to hide them. They stay hidden on this device.',
        now: (n) => `Hidden now (${n})`,
        takeOff: 'Put back',
        clear: 'Show everyone again',
        words: {
            placeholder: 'You can paste straight from a spreadsheet',
            go: 'Hide these gymnasts',
            going: 'Hiding',
            add: (n) => `Hide ${many(n)}`,
            look,
            already: 'hidden',
            leaveTitle: 'Leave without hiding these gymnasts?',
            leaveBody: 'The names you pasted aren’t hidden yet.',
            leave: 'Leave'
        }
    }
};

/** Paste names on Gymnast stats, to see only them or to leave them out. */
export function GymnastListDialog({
    gymnasts,
    lists,
    start,
    onAdd,
    onTakeOff,
    onClear,
    onClose
}: {
    gymnasts: Gymnast[];
    lists: Record<ListUse, ReadonlySet<number>>;
    start: ListUse;
    onAdd: (use: ListUse, gymnasts: Gymnast[]) => void;
    onTakeOff: (use: ListUse, gymnast: Gymnast) => void;
    onClear: (use: ListUse) => void;
    onClose: () => void;
}) {
    const [use, setUse] = useState(start);
    const { intro, now, takeOff, clear, words } = USES[use];
    const listed = gymnasts.filter((g) => lists[use].has(g.id)).sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    const [text, setText] = useState('');
    // With a list already on, more names join it.
    const more = use === 'only' && listed.length > 0 ? { go: 'Add to your list', add: (n: number) => `Add ${many(n)}` } : {};
    const paste = usePasteList({ text, setText, onList: lists[use], poolLimit: null, rows: listed.length > 0 ? 3 : undefined, onAdd: (found) => onAdd(use, found), onLeave: onClose, words: { ...words, ...more } });
    if (paste.ask) return paste.ask;
    return (
        <Dialog open onClose={paste.leave} title="Paste a list">
            <div className="tg">
                <div className="tg__use" role="group" aria-label="What to do with these gymnasts">
                    <SegmentedToggle
                        value={use}
                        onChange={(v: ListUse) => setUse(v)}
                        options={[
                            { value: 'only' as ListUse, label: 'Show only these' },
                            { value: 'hide' as ListUse, label: 'Hide these' }
                        ]}
                    />
                </div>
                {!paste.back && <p className="tg__intro">{intro}</p>}
                {paste.body}
                <div className="dl-paste__foot">
                    {paste.main}
                    {paste.back}
                </div>
                {listed.length > 0 && (
                    <section className="tg__hidden">
                        <div className="tg__head">
                            <h3>{now(listed.length)}</h3>
                            <button type="button" className="dl-link" onClick={() => onClear(use)}>
                                {clear}
                            </button>
                        </div>
                        <ul>
                            {listed.map((g) => (
                                <li key={g.id}>
                                    <span>
                                        {g.firstName} {g.lastName} · {g.team.shortName}
                                    </span>
                                    <button type="button" className="dl-link" aria-label={`${takeOff} ${g.firstName} ${g.lastName}`} onClick={() => onTakeOff(use, g)}>
                                        {takeOff}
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
