import { AwayIcon, ClockIcon, HomeIcon, type DropdownOption } from 'gymcord-design-system';
import type { Metric } from '../lib/scoreMetrics';
import { LineupIcon } from './LineupIcons';

export type ViewMetric = Metric | 'nqs';

/**
 * Every score a gymnast can be shown or sorted by, in the order the menus list them. Lineups and the draft's
 * gymnast pickers share it, so they always match. Leave some out with filter() rather than writing a second list.
 */
export const SCORE_CHOICES: DropdownOption<ViewMetric>[] = [
    { value: 'average', label: 'Average', icon: <LineupIcon name="average" /> },
    { value: 'nqs', label: 'NQS (last season)', icon: <LineupIcon name="nqs" /> },
    { value: 'median', label: 'Median', icon: <LineupIcon name="middle" /> },
    { value: 'mostRecent', label: 'Most recent', icon: <ClockIcon size={18} /> },
    { value: 'high', label: 'Season high', icon: <LineupIcon name="high" /> },
    { value: 'rolling3', label: 'Last 3 meets', icon: <LineupIcon name="meets" /> },
    { value: 'avgHome', label: 'Home average', icon: <HomeIcon size={18} /> },
    { value: 'avgAway', label: 'Away average', icon: <AwayIcon size={18} /> }
];
