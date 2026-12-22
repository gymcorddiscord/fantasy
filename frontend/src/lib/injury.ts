import type { InjuryStatus } from './api';

/** Player-facing injury label. Reports with no known timeline are stored as
 *  short_term with "(timeline unknown)" at the end of the note, so they get a
 *  neutral label instead of "Day-to-day". So do short_term injuries with no note. */
export function injuryLabel(status: InjuryStatus | null | undefined, note?: string | null): string {
    if (status === 'long_term') return 'Out long term';
    if (!note || !note.trim() || /\(timeline unknown\)\s*$/i.test(note)) return 'Injured';
    return 'Day-to-day injury';
}
