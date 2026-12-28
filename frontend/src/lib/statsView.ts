import type { Stat } from './seasonStats';

/** Things about her, shown under her name. */
export type Fact = 'elite' | 'home' | 'transfer' | 'major';

/** What the Gymnast stats table shows: the stats for every event together, the ones for one event, and what's said about her. */
export interface View {
    all: Stat[];
    one: Stat[];
    /** The line of her scores through the season. Computers only, with one event picked. */
    trend: boolean;
    about: (Fact | 'class')[];
}

/** Every stat, in groups. The table's columns come in this order too. */
export const VIEW_GROUPS: { title: string; items: { value: Stat | 'trend'; name: string }[] }[] = [
    { title: 'Scores', items: [{ value: 'average', name: 'Average' }, { value: 'best', name: 'Best events' }, { value: 'nqs', name: 'NQS' }, { value: 'high', name: 'Season high' }, { value: 'mostRecent', name: 'Most recent' }, { value: 'last3', name: 'Last 3 meets' }, { value: 'median', name: 'Median' }] },
    { title: 'How often', items: [{ value: 'n99', name: '9.9+ scores' }, { value: 'n995', name: '9.95+ scores' }, { value: 'hit', name: 'Hit rate' }, { value: 'meets', name: 'Meets competed' }, { value: 'training', name: 'Spotted training' }] },
    { title: 'Progress', items: [{ value: 'rank', name: 'National rank' }, { value: 'teamRank', name: 'Rank on team' }, { value: 'improving', name: 'Improving' }, { value: 'trend', name: 'Trend line' }] }
];
export const VIEW_ABOUT: { value: Fact | 'class'; name: string }[] = [
    { value: 'class', name: 'Class' },
    { value: 'elite', name: 'Elite' },
    { value: 'home', name: 'Home' },
    { value: 'transfer', name: 'Transferred from' },
    { value: 'major', name: 'Major' }
];
export const VIEW_ORDER = VIEW_GROUPS.flatMap((g) => g.items.map((i) => i.value)).filter((v): v is Stat => v !== 'trend');

/** Phones and computers each keep their own view, so turning a tablet doesn't lose one. */
export type Screen = 'phone' | 'computer';
export const START_VIEWS: Record<Screen, View> = {
    phone: { all: ['average'], one: ['average', 'nqs', 'high', 'n99'], trend: false, about: [] },
    computer: { all: ['average', 'nqs'], one: ['average', 'nqs', 'high', 'mostRecent', 'median', 'n99', 'n995', 'meets'], trend: true, about: ['class'] }
};

const KEY = 'gymcordStatsView';
/** The views picked last time. Anything this version doesn't know is left out. */
export function loadViews(): Record<Screen, View> {
    try {
        // Where v0.3.163 and v0.3.178 kept them.
        localStorage.removeItem('gymcordStatsPicked');
        localStorage.removeItem('gymcordStatsMore');
        const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<Screen, Partial<View>>>;
        const read = (screen: Screen): View => {
            const [start, was] = [START_VIEWS[screen], saved[screen]];
            const stats = (list: unknown, or: Stat[], fits: (s: Stat) => boolean = () => true) => {
                const known = Array.isArray(list) ? VIEW_ORDER.filter((s) => list.includes(s) && fits(s)) : [];
                return known.length > 0 ? known : or;
            };
            return {
                all: stats(was?.all, start.all),
                // Totals of several events have no place beside one event.
                one: stats(was?.one, start.one, (s) => s !== 'best'),
                trend: typeof was?.trend === 'boolean' ? was.trend : start.trend,
                about: Array.isArray(was?.about) ? VIEW_ABOUT.map((a) => a.value).filter((a) => was.about!.includes(a)) : start.about
            };
        };
        return { phone: read('phone'), computer: read('computer') };
    } catch {
        return START_VIEWS;
    }
}
export function saveViews(views: Record<Screen, View>) {
    try {
        localStorage.setItem(KEY, JSON.stringify(views));
    } catch {
        // A full or blocked store only means it isn't remembered.
    }
}

/** How many stats fit across the table without squeezing her name. */
export function roomFor(width: number, event: number | 'all', view: View): number {
    if (width <= 350) return event === 'all' ? 1 : 3;
    if (width <= 760) return event === 'all' ? 1 : 4;
    if (event === 'all') return width >= 1360 ? 4 : width >= 1130 ? 3 : width >= 860 ? 2 : 1;
    const others = 64 + 200 + (view.about.includes('class') ? 50 : 0) + (view.trend ? (width <= 900 ? 114 : 176) : 0);
    return Math.max(3, Math.floor((width - others) / 75));
}
