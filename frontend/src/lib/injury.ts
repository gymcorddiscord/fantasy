import type { InjuryStatus } from './api';

/** Player-facing injury label. Reports with no known timeline are stored as
 *  short_term with "(timeline unknown)" at the end of the note, so they get a
 *  neutral label instead of "Day-to-day". So do short_term injuries with no note. */
export function injuryLabel(status: InjuryStatus | null | undefined, note?: string | null): string {
    if (status === 'long_term') return 'Out long term';
    if (!note || !note.trim() || /\(timeline unknown\)\s*$/i.test(note)) return 'Injured';
    return 'Day-to-day injury';
}

const NO_TIMELINE = /\s*\(timeline unknown\)\s*$/i;

/** The same, in the pieces a gymnast's pop-up shows. */
export function injuryParts(status: InjuryStatus | null | undefined, note?: string | null): { label: string; what: string; noTimeline: boolean } {
    const what = (note ?? '').replace(NO_TIMELINE, '').trim();
    return {
        label: injuryLabel(status, note).replace(/ injury$/, ''),
        // "Injured, unknown injury" says it twice.
        what: /^unknown injury$/i.test(what) ? '' : what,
        noTimeline: NO_TIMELINE.test(note ?? '')
    };
}
