/** Typing a meet's scores in by hand: what the sheet loads, saves and understands, and who can use it. */
import { supabase } from './supabase';
import { fmtScore, type Event } from './lineups';

export interface ScoreMeet {
    id: number;
    date: string;
    time: string | null;
    name: string | null;
    host: number | null;
    /** It's 5 minutes before the meet or later, so its scores can be typed in. */
    open: boolean;
    opens: string;
    /** Closed again, for people who aren't admins. */
    over: boolean;
    /** Road to Nationals has given all of its scores. */
    done: boolean;
    teams: number[];
    scores: number;
}

export interface SheetGymnast {
    id: number;
    firstName: string;
    lastName: string;
    teamId: number;
}

export interface SheetScore {
    /** The one that counts. */
    score: number | null;
    /** What someone typed. */
    typed: number | null;
    /** What Road to Nationals has, when someone also typed one. */
    source: number | null;
}

/** Only admins change a score that Road to Nationals or a file gave. Everyone else plays in leagues too. */
export const isLocked = (s: SheetScore, admin: boolean) => !admin && s.score !== null && (s.typed === null || s.source !== null);

const inET = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...options });
/** "6:55 PM ET", or "at midnight ET" for a meet whose time nobody knows yet. */
export function opensAt(meet: ScoreMeet): string {
    const text = inET({ hour: 'numeric', minute: '2-digit' }).format(new Date(meet.opens));
    return text === '12:00 AM' ? 'midnight ET' : `${text} ET`;
}

export const NO_SCORE: SheetScore = { score: null, typed: null, source: null };
export const cellKey = (gymnastId: number, event: Event) => `${gymnastId}:${event}`;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function scoreMeets(season: number, week: number): Promise<ScoreMeet[]> {
    const { data, error } = await supabase.rpc('admin_score_meets', { p_season: season, p_week: week });
    if (error) throw error;
    return data as ScoreMeet[];
}

export async function loadSheet(meet: ScoreMeet): Promise<{ gymnasts: SheetGymnast[]; scores: Map<string, SheetScore> }> {
    const [roster, scored] = await Promise.all([
        supabase.from('gymnasts').select('id, first_name, last_name, ncaa_team_id').in('ncaa_team_id', meet.teams).eq('active', true),
        supabase
            .from('scores')
            .select('gymnast_id, event, score, typed_score, source_score, gymnasts!inner ( id, first_name, last_name, ncaa_team_id )')
            .eq('meet_date', meet.date)
            .in('gymnasts.ncaa_team_id', meet.teams)
    ]);
    if (roster.error) throw roster.error;
    if (scored.error) throw scored.error;
    // Someone who left the roster after competing still shows with her score.
    const people = new Map<number, SheetGymnast>();
    for (const g of [...roster.data, ...scored.data.map((s: any) => s.gymnasts)] as any[]) {
        people.set(g.id, { id: g.id, firstName: g.first_name, lastName: g.last_name, teamId: g.ncaa_team_id });
    }
    return {
        gymnasts: [...people.values()].sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName)),
        scores: new Map(scored.data.map((s: any) => [cellKey(s.gymnast_id, s.event), { score: num(s.score), typed: num(s.typed_score), source: num(s.source_score) }]))
    };
}

/**
 * Who has competed each event this season or last, as cell keys. On a phone they're listed first: about six of a school's
 * twenty are up. A school at a time, because one answer holds 1,000 rows at most.
 */
export async function usuallyUp(gymnasts: SheetGymnast[], season: number): Promise<Set<string>> {
    const schools = [...new Set(gymnasts.map((g) => g.teamId))];
    const answers = await Promise.all(
        schools.map((id) =>
            supabase
                .from('gymnast_event_season_metrics')
                .select('gymnast_id, event')
                .in('season_year', [season - 1, season])
                .neq('event', 'aa')
                .in('gymnast_id', gymnasts.filter((g) => g.teamId === id).map((g) => g.id))
        )
    );
    return new Set(answers.flatMap(({ data }) => (data ?? []).map((r: any) => cellKey(r.gymnast_id, r.event))));
}

/** Saves one score, or takes it away with null. Answers what counts now. */
export async function typeScore(meetId: number, gymnastId: number, event: Event, score: number | null): Promise<SheetScore> {
    const { data, error } = await supabase.rpc('admin_type_score', { p_meet: meetId, p_gymnast: gymnastId, p_event: event, p_score: score });
    if (error) throw error;
    return { score: num(data.score), typed: num(data.typed), source: num(data.source) };
}

export interface ScorePerson {
    id: string;
    name: string;
    username: string;
    access: boolean;
    /** How many scores they've typed. */
    typed: number;
}

/** Everyone with access, or with a search, players whose name or Discord username has it. For the site's owner only. */
export async function scorePeople(search = ''): Promise<ScorePerson[]> {
    const { data, error } = await supabase.rpc('owner_score_people', { p_search: search });
    if (error) throw error;
    return data as ScorePerson[];
}

export async function setScoreAccess(userId: string, on: boolean): Promise<void> {
    const { error } = await supabase.rpc('owner_set_score_access', { p_user: userId, p_on: on });
    if (error) throw error;
}

/** When the database turned a score down, why. Null when it just didn't get there, so trying again makes sense. */
export const refusal = (e: unknown): string | null => {
    const { code, message } = e as { code?: string; message?: string };
    return code === '23514' || code === '42501' ? (message ?? null) : null;
};

/** One score as it is now. */
export async function loadScore(meet: ScoreMeet, gymnastId: number, event: Event): Promise<SheetScore> {
    const { data, error } = await supabase.from('scores').select('score, typed_score, source_score').eq('gymnast_id', gymnastId).eq('event', event).eq('meet_date', meet.date).maybeSingle();
    if (error) throw error;
    return data ? { score: num(data.score), typed: num(data.typed_score), source: num(data.source_score) } : NO_SCORE;
}

/** 9875, 9.875 and 9,875 are all 9.875, and 10 is a 10. Null is an empty box, undefined isn't a score. */
export function readScore(text: string): number | null | undefined {
    const t = text.trim().replace(',', '.');
    if (!t) return null;
    let v: number;
    if (/^\d{1,2}\.\d{0,4}$/.test(t)) v = Number(t);
    else if (/^100*$/.test(t) && t.length > 1) v = 10;
    else if (/^\d{1,5}$/.test(t)) v = Number(`${t[0]}.${t.slice(1)}`);
    else return undefined;
    return v > 0 && v <= 10 ? v : undefined;
}

/** Three decimals, or four when a big meet's judges average to one. A perfect 10 is 10.00, like everywhere else. */
export const showScore = (v: number) => (Math.abs(v * 1000 - Math.round(v * 1000)) > 0.01 ? v.toFixed(4) : fmtScore(v));

/** Falls happen, but a score this low is more often a slip of the finger. */
export const looksLow = (v: number) => v < 8;

/** What a school's best five on an event add up to, to compare with its real total. */
export const eventTotal = (scores: number[]) => [...scores].sort((a, b) => b - a).slice(0, 5).reduce((n, s) => n + s, 0);

/** Who a typed last name (or first name) means. `from` is her school, which is looked through first. */
export function findByName(gymnasts: SheetGymnast[], typed: string, from: number): SheetGymnast | undefined {
    const plain = (s: string) => s.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
    const q = plain(typed);
    if (!q) return undefined;
    const near = [...gymnasts.filter((g) => g.teamId === from), ...gymnasts.filter((g) => g.teamId !== from)];
    return near.find((g) => plain(g.lastName).startsWith(q)) ?? near.find((g) => plain(g.firstName).startsWith(q));
}
