import { api, type League, type LeagueMembership } from './api';
import { WEEK_1_DRAFTS_BY } from './draftDeadline';
import { downloadFile } from './spreadsheet';
import { supabase } from './supabase';
import type { DraftView } from './useSharedDraft';
import { slowDraft } from './slowDraft';

export interface CalendarEntry {
    /** The same for a league's draft every time, so adding it again updates the first one. */
    uid: string;
    title: string;
    details: string;
    url: string;
    start: Date;
    end: Date;
    /** When the calendar file reminds you, in minutes before the start. */
    remind: number;
}

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;
/** An autodraft picks for you, so there's nothing to sit through. */
const AUTODRAFT_MS = QUARTER;
/** Leagues without a team limit keep growing until the draft. Most drafts on the site have had 5 to 10 teams. */
export const USUAL_TEAMS = 8;

/**
 * How long to set aside for a live draft (ms): half the clock for every pick, up to the next quarter of an hour.
 * Like the time left in the draft room (useDraftTimeLeft), because hardly anyone uses the whole clock.
 */
export function liveDraftLength(teams: number, rounds: number, seconds: number): number {
    return Math.max(QUARTER, Math.ceil((teams * rounds * seconds * 500) / QUARTER) * QUARTER);
}

type DraftLeague = Pick<League, 'id' | 'name' | 'draftStyle' | 'slowDraft' | 'draftWheel' | 'slowSeconds' | 'maxTeams' | 'rosterSize'>;

/** A league's draft as a calendar entry. Leaves out the invite code: people share their calendars. */
export function draftEntry(league: DraftLeague, startAt: number, { live, playing = true }: { live?: { teams: number; seconds: number }; /** False for a league host without a team. */ playing?: boolean } = {}): CalendarEntry {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}#/league/${league.id}`;
    if (league.slowDraft) {
        return {
            uid: `draft-${league.id}@gymcord-fantasy`,
            title: `Slow draft starts: ${league.name}`,
            details: [
                `Your league's slow draft on Gymcord Fantasy starts now. You don't need to be online. ${slowDraft(league.draftWheel, league.slowSeconds)}`,
                url,
                "If the draft time changes, this entry won't update. The Draft tab always has the current time."
            ].join('\n\n'),
            url,
            start: new Date(startAt),
            end: new Date(startAt + QUARTER),
            remind: 60
        };
    }
    const length = live ? liveDraftLength(league.maxTeams ?? Math.max(live.teams, USUAL_TEAMS), league.rosterSize, live.seconds) : AUTODRAFT_MS;
    return {
        uid: `draft-${league.id}@gymcord-fantasy`,
        title: `${live ? 'Live draft' : 'Autodraft'}: ${league.name}`,
        details: [
            live
                ? "Your league's live draft on Gymcord Fantasy, where teams take turns picking. Open this link a few minutes early. The draft opens when your league host starts it, and it can end earlier or later than this entry says."
                : playing
                  ? "Rank the gymnasts you want on your draft list before this starts. Gymcord Fantasy picks your team from that list, so you don't need to be online for the draft."
                  : "Gymcord Fantasy picks every team from the players' draft lists at this time.",
            url,
            "If the draft time changes, this entry won't update. The Draft tab always has the current time."
        ].join('\n\n'),
        url,
        start: new Date(startAt),
        end: new Date(startAt + length),
        remind: live ? 15 : 60
    };
}

/** The entry with the draft time as it is now: the league host may have moved it since this page loaded. */
export async function freshDraftEntry({ id, league, isPlaying: playing }: LeagueMembership): Promise<CalendarEntry> {
    let at = league.autodraftStartAt;
    if (league.draftStyle !== 'live') {
        at = (await api.getMembershipById(id))?.league.autodraftStartAt ?? at;
        return draftEntry(league, new Date(at!).getTime(), { playing });
    }
    // p_here is false: looking at a menu doesn't count as being here for the draft.
    const { data, error } = await supabase.rpc('live_draft_sync', { p_league: league.id, p_have: 0, p_undos: 0, p_here: false });
    if (error) throw error;
    const draft = data as DraftView;
    return draftEntry(league, draft.start_at ?? new Date(at!).getTime(), { live: { teams: draft.teams.length, seconds: draft.seconds }, playing });
}

/** The last moment to draft in time for Week 1. */
export function deadlineEntry(): CalendarEntry {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}`;
    return {
        uid: 'week-1-draft-deadline-2027@gymcord-fantasy',
        title: 'Gymcord Fantasy: finish drafting for Week 1',
        details: ['Leagues that want to play Week 1 should finish drafting by this time, so everyone can set a lineup before it locks.', url].join('\n\n'),
        url,
        start: WEEK_1_DRAFTS_BY,
        end: new Date(WEEK_1_DRAFTS_BY.getTime() + QUARTER),
        remind: 24 * 60
    };
}

/** 20270105T010000Z. In UTC, so it's the right moment in every time zone. */
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, '');

/** Opens Google Calendar with everything filled in. On Android it goes to the app, or to the website without it. */
export function googleCalendarUrl(e: CalendarEntry, android = /android/i.test(navigator.userAgent)): string {
    const query = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.start)}/${stamp(e.end)}`, details: e.details });
    const page = `calendar.google.com/calendar/render?${query}`;
    return android ? `intent://${page}#Intent;scheme=https;package=com.google.android.calendar;S.browser_fallback_url=${encodeURIComponent(`https://${page}`)};end` : `https://${page}`;
}

const text = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

/** Lines in a calendar file can't be longer than 75 bytes. The rest goes on the next line, after a space. */
function fold(line: string): string {
    const encoder = new TextEncoder();
    let out = '';
    let size = 0;
    for (const char of line) {
        const bytes = encoder.encode(char).length;
        if (size + bytes > 75) {
            out += '\r\n ';
            size = 1;
        }
        out += char;
        size += bytes;
    }
    return out;
}

export function calendarFile(e: CalendarEntry, now: Date): string {
    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Gymcord//Gymcord Fantasy//EN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:${e.uid}`,
        `DTSTAMP:${stamp(now)}`,
        // Counts up, so a calendar knows which of two copies is newer.
        `SEQUENCE:${Math.floor(now.getTime() / MINUTE)}`,
        `DTSTART:${stamp(e.start)}`,
        `DTEND:${stamp(e.end)}`,
        `SUMMARY:${text(e.title)}`,
        `DESCRIPTION:${text(e.details)}`,
        `URL:${e.url}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${text(e.title)}`,
        `TRIGGER:-PT${e.remind}M`,
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR',
        ''
    ].map(fold).join('\r\n');
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * Hands over the calendar file. Returns what to tell the person, or null when their device already shows them.
 * On iPhones only Safari itself opens the file, so other browsers and the home screen version use the share menu.
 */
export async function saveCalendarFile(e: CalendarEntry, what: 'draft' | 'deadline' = 'draft'): Promise<string | null> {
    const file = new File([calendarFile(e, new Date())], `${what}.ics`, { type: 'text/calendar' });
    const safari = !(navigator as { standalone?: boolean }).standalone && !/CriOS|FxiOS|EdgiOS|GSA/.test(navigator.userAgent);
    if (isIos() && !safari && navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return null;
        } catch (err) {
            // They closed the share menu.
            if (err instanceof DOMException && err.name === 'AbortError') return null;
        }
    }
    downloadFile(file, file.name);
    return isIos() ? null : `Calendar file saved. Open it to add the ${what}.`;
}
