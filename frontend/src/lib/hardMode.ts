import { createContext, useContext } from 'react';
import type { League } from './api';
import { isPreDraft } from './predraft';

/**
 * Hard mode: a league that drafts on the site can hide gymnasts' stats until its draft ends, from everyone in it, the host too.
 * The draft pages put this around what they show, and whatever shows, sorts by or suggests from scores asks it.
 * It hides stats on the draft pages only. Gymnast stats stays open to every member.
 */
const StatsHidden = createContext(false);
export const StatsHiddenProvider = StatsHidden.Provider;
export const useStatsHidden = () => useContext(StatsHidden);

export const hidesStats = (league: Pick<League, 'hardMode' | 'draftStyle' | 'autodraftCompletedAt'> | null | undefined) => Boolean(league?.hardMode && isPreDraft(league));

/** Said wherever stats would otherwise be. */
export const HARD_MODE_NOTE = 'Hard mode is on, so stats are hidden until the draft ends.';
