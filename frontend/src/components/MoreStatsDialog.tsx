import { Dialog } from 'gymcord-design-system';
import { LineupIcon } from './LineupIcons';

/** Numbers for each event. */
type Number4 = 'improving' | 'teamRank';
/** Things about her, shown under her name. */
export type Fact = 'elite' | 'home' | 'transfer' | 'major';
export type Extra = Number4 | Fact;

type Icon = Parameters<typeof LineupIcon>[0]['name'];
const groups = (season: number, phone: boolean): { title: string; items: { value: Extra; icon: Icon; name: string; says?: string }[] }[] => [
    {
        title: phone ? 'For each event, in the stat menu' : 'For each event',
        items: [
            { value: 'improving', icon: 'improving', name: 'Improving', says: 'How much higher her average was in the second half of her meets.' },
            { value: 'teamRank', icon: 'teamRank', name: 'School rank', says: `Her chance of making lineups: her place on her school\u2019s ${season + 1} roster by ${season} average. Six compete on each event.` }
        ]
    },
    {
        title: 'Under her name',
        items: [
            { value: 'elite', icon: 'elite', name: 'Has competed elite' },
            { value: 'home', icon: 'place', name: 'Home state or country' },
            { value: 'transfer', icon: 'transfer', name: 'School she transferred from' },
            { value: 'major', icon: 'major', name: 'Major' }
        ]
    }
];

/** Everything else the page can show. Each one picked goes on the page and in the filters. */
export function MoreStatsDialog({ on, season, phone, onPick, onClose }: { on: Extra[]; season: number; phone: boolean; onPick: (e: Extra) => void; onClose: () => void }) {
    return (
        <Dialog
            open
            title="More stats"
            onClose={onClose}
            actions={
                <button type="button" className="pf__show" onClick={onClose}>
                    Done
                </button>
            }
        >
            <p className="st-extra__intro">Turn one on to add it to the page and to the filters.</p>
            {groups(season, phone).map((g) => (
                <div key={g.title} role="group" aria-label={g.title}>
                    <h4 className="st-extra__title">{g.title}</h4>
                    {g.items.map((i) => (
                        <label key={i.value} className="st-extra">
                            <LineupIcon name={i.icon} size={20} />
                            <span>
                                {i.name}
                                {i.says && <small>{i.says}</small>}
                            </span>
                            <input type="checkbox" checked={on.includes(i.value)} onChange={() => onPick(i.value)} />
                        </label>
                    ))}
                </div>
            ))}
        </Dialog>
    );
}
