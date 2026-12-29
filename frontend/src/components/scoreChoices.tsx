import type { ReactNode } from 'react';
import { AwayIcon, ClockIcon, GraduationCapIcon, HomeIcon, type DropdownOption } from 'gymcord-design-system';
import type { MoreStat } from '../lib/poolStats';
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

export interface ScoreOption<T extends string = string> {
    value: T;
    label: string;
    /** After the label, in the open menu only. */
    note?: string;
    icon: ReactNode;
}

/** Freshmen's best club scores. */
export const CLUB_CHOICE: ScoreOption<'club'> = { value: 'club', label: 'Level 10 high', note: 'FR only', icon: <GraduationCapIcon size={18} /> };

/** Numbers that aren't a score, under More on Lineups and in your own draft list. */
export type NumberStat = Exclude<MoreStat, 'last3'>;
export const NUMBER_CHOICES: ScoreOption<NumberStat>[] = [
    { value: 'hit', label: 'Hit rate %', icon: <LineupIcon name="hit" /> },
    { value: 'meets', label: 'Meets competed %', icon: <LineupIcon name="competed" /> },
    { value: 'n995', label: '9.95+ scores', icon: <LineupIcon name="shootingStar" /> },
    { value: 'n99', label: '9.9+ scores', icon: <LineupIcon name="star" /> },
    { value: 'teamRank', label: 'Rank on team', icon: <LineupIcon name="teamRank" /> }
];

/** Everything Lineups can show beside a gymnast. */
export type LineupStat = ViewMetric | 'club' | NumberStat;
const scores = (...values: ViewMetric[]): ScoreOption<LineupStat>[] => values.map((v) => SCORE_CHOICES.find((c) => c.value === v) as ScoreOption<ViewMetric>);
export const LINEUP_STATS: ScoreOption<LineupStat>[] = scores('average', 'nqs', 'median', 'high', 'avgHome', 'avgAway');
/** A tap further, under More. */
export const MORE_LINEUP_STATS: ScoreOption<LineupStat>[] = [...scores('mostRecent', 'rolling3'), CLUB_CHOICE, ...NUMBER_CHOICES];
const ALL_LINEUP_STATS = [...LINEUP_STATS, ...MORE_LINEUP_STATS];
export const isLineupStat = (v: string): v is LineupStat => ALL_LINEUP_STATS.some((o) => o.value === v);
export const isNumberStat = (v: string): v is NumberStat => NUMBER_CHOICES.some((o) => o.value === v);
export const lineupStatLabel = (v: LineupStat) => (v === 'nqs' ? 'NQS' : ALL_LINEUP_STATS.find((o) => o.value === v)!.label);
