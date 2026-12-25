import { useState } from 'react';
import { Button, SegmentedToggle } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { Gymnast } from '../lib/api';
import { inPool, PoolLimit, poolWho } from '../lib/draftPool';
import { OtherList } from '../lib/otherLists';
import { LeagueBadge } from './LeagueBadge';

/** Copy the draft list of another of your teams, in its order. */
export function CopyListDialog({ others, list, poolLimit, onCopy, onClose }: { others: OtherList[]; list: Gymnast[]; poolLimit: PoolLimit; onCopy: (next: Gymnast[], text: string) => void; onClose: () => void }) {
    const [from, setFrom] = useState(others[0]);
    const [how, setHow] = useState<'end' | 'replace'>('end');
    const allowed = from.list.filter((g) => inPool(g, poolLimit));
    const outside = from.list.length - allowed.length;
    const have = new Set(how === 'end' ? list.map((g) => g.id) : []);
    const adding = allowed.filter((g) => !have.has(g.id));
    const already = allowed.length - adding.length;
    const s = (n: number) => (n === 1 ? '' : 's');
    return (
        <Dialog
            open
            title="Copy a draft list"
            onClose={onClose}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={adding.length === 0} onClick={() => onCopy(how === 'end' ? [...list, ...adding] : adding, `Copied ${adding.length} from ${from.team.league.name}`)}>
                        {adding.length === 0 ? 'Nothing to copy' : `${list.length === 0 ? 'Copy' : how === 'end' ? 'Add' : 'Replace with'} ${adding.length} gymnast${s(adding.length)}`}
                    </Button>
                </>
            }
        >
            <div className="copyl">
                <div className="copyl__teams" role="radiogroup" aria-label="Copy from">
                    {others.map((o) => (
                        <button key={o.team.id} type="button" role="radio" aria-checked={o === from} onClick={() => setFrom(o)}>
                            <span className="copyl__icon">
                                <LeagueBadge icon={o.team.league.leagueIcon} color1={o.team.teamColor1} color2={o.team.teamColor2} size="sm" />
                            </span>
                            <span className="copyl__name">
                                <strong>{o.team.league.name}</strong>
                                <span>{o.team.teamName}</span>
                            </span>
                            <span className="copyl__n">{o.list.length} gymnast{s(o.list.length)}</span>
                        </button>
                    ))}
                </div>
                {list.length > 0 && (
                    <div className="ls-field">
                        <span className="ls-label">Your list in this league already has {list.length} gymnast{s(list.length)}</span>
                        <SegmentedToggle
                            size="sm"
                            value={how}
                            onChange={(v: 'end' | 'replace') => setHow(v)}
                            options={[
                                { value: 'end', label: 'Add after them' },
                                { value: 'replace', label: 'Replace them' }
                            ]}
                        />
                    </div>
                )}
                {(outside > 0 || already > 0) && (
                    <p className="tr-fine">
                        {already > 0 && `${already} ${already === 1 ? 'is' : 'are'} already on your list. `}
                        {outside > 0 && `${outside} can’t be drafted here, because this league’s draft pool is ${poolWho(poolLimit)}.`}
                    </p>
                )}
            </div>
        </Dialog>
    );
}
