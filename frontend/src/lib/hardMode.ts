import { createContext, useContext } from 'react';
import type { League } from './api';
import { isPreDraft } from './predraft';

/**
 * Hard mode: a league that drafts on the site can hide gymnasts' stats until its draft ends, from everyone in it, the host too.
 * The draft pages put this around what they show, and whatever shows, sorts by or suggests from scores asks it.
 * It hides stats on the draft pages only. Gymnast stats stays open to every member.
 * A league with aliases (lib/aliases.ts) has no stats to show either, until everyone is who they are.
 */
export type HiddenStats = false | 'hard' | 'aliases';
const StatsHidden = createContext<HiddenStats>(false);
export const StatsHiddenProvider = StatsHidden.Provider;
export const useStatsHidden = () => useContext(StatsHidden);

export const hidesStats = (league: Pick<League, 'hardMode' | 'aliasMode' | 'draftStyle' | 'autodraftCompletedAt'> | null | undefined): HiddenStats =>
    !league || !isPreDraft(league) ? false : league.aliasMode ? 'aliases' : league.hardMode && 'hard';

/** Said wherever stats would otherwise be. */
export const HIDDEN_NOTE = {
    hard: 'Hard mode is on, so stats are hidden until the draft ends.',
    aliases: 'Each alias stands for a gymnast. You’ll find out who when the draft ends.'
};
