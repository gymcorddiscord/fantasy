import { useEffect, useState } from 'react';
import type { Gymnast } from './api';
import { inPool, partsOf, type PoolLimit } from './draftPool';
import { supabase } from './supabase';

/**
 * "Every team has one of each": what's in leagues.every_team, and the sums behind it. The database checks every pick, trade and
 * move itself (db/migrations/20270408_every_team.sql), so keep the two the same.
 *
 * What a gymnast fits is a mask: bit 0 for the first kind on the league's list, bit 1 for the second, and so on. One gymnast fills
 * one spot, and moves to another by herself when that fills more of them.
 */
export interface Kind {
    /** As saved, and as pool_gymnasts() reads it. */
    id: string;
    /** "Senior" */
    name: string;
    /** "a senior", in the middle of a sentence. */
    one: string;
    /** "seniors" */
    many: string;
}
const kind = (id: string, name: string, many = `${name.toLowerCase()}s`, one = `a ${name.toLowerCase()}`): Kind => ({ id, name, one, many });

export const KIND_GROUPS: { title: string; note?: string; kinds: Kind[] }[] = [
    {
        title: 'Year',
        kinds: [kind('freshmen', 'Freshman', 'freshmen'), kind('class:SO', 'Sophomore'), kind('class:JR', 'Junior'), kind('class:SR', 'Senior'), kind('class:5TH', '5th year')]
    },
    {
        title: 'Events with a score last season',
        note: 'Freshmen have no college scores yet.',
        kinds: [kind('events:4', 'All-arounder', 'all-arounders', 'an all-arounder'), kind('events:3', '3-eventer'), kind('events:2', '2-eventer'), kind('events:1', '1-eventer')]
    },
    {
        title: 'Background',
        kinds: [
            kind('transfers', 'Transfer'),
            kind('elite', 'Former elite'),
            kind('abroad', 'International', 'international gymnasts', 'an international gymnast'),
            kind('injured', 'Currently injured', 'injured gymnasts', 'an injured gymnast')
        ]
    }
];
const KINDS = new Map(KIND_GROUPS.flatMap((g) => g.kinds).map((k) => [k.id, k]));
export const MOST_KINDS = 8;
/** A kind this version of the site doesn't know yet shows as saved. */
export const kindOf = (id: string): Kind => KINDS.get(id) ?? { id, name: id, one: id, many: id };
/** The saved ones, in the order the form has them. */
export const inFormOrder = (ids: string[]) => [...KINDS.keys()].filter((id) => ids.includes(id));

export const listed = (words: string[], and = 'and') => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${and} ${words[words.length - 1]}`);
/** "a senior, a transfer and an all-arounder" */
export const oneOfEach = (ids: string[]) => listed(ids.map((id) => kindOf(id).one));
/** "Every team has a senior and a transfer." */
export const everyTeamRule = (ids: string[]) => `Every team has ${oneOfEach(ids)}. One gymnast fills one spot. Waivers and trades follow this too.`;

const bits = (m: number) => {
    let n = 0;
    for (let x = m; x; x &= x - 1) n++;
    return n;
};

export interface EveryTeam {
    kinds: string[];
    /** What each gymnast fits. Anyone who isn't in it fits nothing. */
    fits: ReadonlyMap<number, number>;
}
export const fitsOf = (et: EveryTeam, id: number) => et.fits.get(id) ?? 0;
const allOf = (et: EveryTeam) => (1 << et.kinds.length) - 1;

/** Who fills each spot, by its place on the league's list, with as many filled as possible and the first ones first. */
export function fillSpots<T>(team: T[], maskOf: (g: T) => number, kinds: number): Map<number, T> {
    const by = new Map<number, T>();
    const give = (spot: number, tried: Set<T>): boolean => {
        for (const g of team) {
            if (!(maskOf(g) & (1 << spot)) || tried.has(g)) continue;
            tried.add(g);
            const now = [...by].find(([, x]) => x === g)?.[0];
            if (now === undefined || give(now, tried)) {
                by.set(spot, g);
                return true;
            }
        }
        return false;
    };
    for (let i = 0; i < kinds; i++) give(i, new Set());
    return by;
}
/** The spots in `spots` that these gymnasts leave empty, at best. */
const need = (masks: number[], spots: number, kinds: number) => bits(spots) - fillSpots(masks.map((m) => ({ m })), (x) => x.m & spots, kinds).size;

/** The kinds this team has nobody for. */
export function missing(et: EveryTeam, team: Gymnast[]): string[] {
    const by = fillSpots(team, (g) => fitsOf(et, g.id), et.kinds.length);
    return et.kinds.filter((_, i) => !by.has(i));
}

/** Why a team would come up short, or null when it's fine. The database lets it through anyway when nobody who fits is left. */
export function shortAfter(et: EveryTeam | null, before: Gymnast[], after: Gymnast[], rosterSize: number): string | null {
    if (!et) return null;
    const gone = missing(et, after);
    // A team that's already short can get there one move at a time, as long as everyone it adds helps.
    const added = after.filter((g) => !before.some((b) => b.id === g.id)).length;
    return gone.length > rosterSize - after.length && missing(et, before).length - gone.length < Math.max(1, added) ? oneOfEach(gone) : null;
}

export interface Turn {
    /** Whether this team can pick her right now. */
    ok: (id: number) => boolean;
    /** Every pick this team has left has to fill a spot. */
    forced: boolean;
    /** Why not, for someone who isn't ok. */
    why: (id: number) => string;
}

/** What one team may pick. Null means anyone. The same steps as every_team_turn() in the database. */
export function turnOf(et: EveryTeam, pool: Gymnast[], taken: ReadonlySet<number>, rosters: number[][], mine: number[], rosterSize: number): Turn | null {
    const k = et.kinds.length;
    const all = allOf(et);
    const masksOf = (ids: number[]) => ids.map((id) => fitsOf(et, id));
    const left = new Map<number, number>();
    for (const g of pool) if (!taken.has(g.id) && g.injuryStatus !== 'long_term') left.set(fitsOf(et, g.id), (left.get(fitsOf(et, g.id)) ?? 0) + 1);
    const count = (spots: number) => [...left].reduce((n, [m, c]) => n + (m & spots ? c : 0), 0);
    const my = masksOf(mine);
    const teams = rosters.map(masksOf);
    const total = teams.reduce((n, t) => n + need(t, all, k), 0);
    if (left.size === 0 || total === 0) return null;
    const myNeed = need(my, all, k);
    const open = rosterSize - mine.length - 1;
    const forced = myNeed > open;
    let scarce = 0;
    for (let i = 0; i < k; i++) if (count(1 << i) <= total) scarce |= 1 << i;
    const tight: number[] = [];
    for (let s = scarce; s > 0; s = (s - 1) & scarce) {
        const short = teams.reduce((n, t) => n + need(t, s, k), 0);
        if (short > 0 && short >= count(s)) tight.push(s);
    }
    tight.sort((a, b) => bits(a) - bits(b) || a - b);
    if (!forced && tight.length === 0) return null;

    const helps = (m: number) => need([...my, m], all, k) < myNeed;
    const held = (m: number) => tight.find((s) => m & s && need([...my, m], s, k) >= need(my, s, k));
    const masks = [...left.keys()];
    let allowed = new Set(masks.filter((m) => (!forced || helps(m)) && held(m) === undefined));
    if (allowed.size === 0) allowed = new Set(masks.filter(helps));
    // It can't be done anymore, so the rule lets go.
    if (allowed.size === 0) return null;
    const names = (spots: number, word: 'one' | 'many') => listed(et.kinds.filter((_, i) => spots & (1 << i)).map((id) => kindOf(id)[word]));
    return {
        ok: (id) => allowed.has(fitsOf(et, id)) || (!left.has(fitsOf(et, id)) && (!forced || helps(fitsOf(et, id)))),
        forced,
        why: (id) => {
            const m = fitsOf(et, id);
            const s = held(m);
            if (s !== undefined && (!forced || helps(m))) return `The ${names(s, 'many')} left are being held for teams that still need ${bits(s) === 1 ? 'one' : 'them'}.`;
            const by = fillSpots(my.map((x) => ({ x })), (g) => g.x, k);
            return `This team still needs ${listed(et.kinds.filter((_, i) => !by.has(i)).map((id) => kindOf(id).one))}, and has ${open <= 0 ? 'one pick' : `${open + 1} picks`} left.`;
        }
    };
}

/** Why a list can't go with these draft pool limits, or null when it can. */
export function clashesWith(limit: PoolLimit): string | null {
    const p = partsOf(limit);
    const what = p.freshmen ? 'freshmen only' : p.kinds.length > 0 ? 'only some types of gymnast' : p.onePerSchool ? 'one gymnast per school' : p.leftovers ? 'a leftover league' : null;
    return what && `Doesn’t work with ${what}`;
}

/** How many teams there are enough gymnasts for, up to the site's own limit of 50. `ids` says who fits each kind. */
export function teamsWithOneEach(kinds: string[], ids: Record<string, number[]>, everyone: Gymnast[], limit: PoolLimit): number {
    const masks = new Map<number, number>();
    kinds.forEach((id, i) => ids[id]?.forEach((g) => masks.set(g, (masks.get(g) ?? 0) | (1 << i))));
    const left = new Map<number, number>();
    for (const g of everyone) {
        const m = masks.get(g.id);
        if (m && g.injuryStatus !== 'long_term' && inPool(g, limit)) left.set(m, (left.get(m) ?? 0) + 1);
    }
    let most = 50;
    for (let s = 1; s < 1 << kinds.length; s++) most = Math.min(most, Math.floor([...left].reduce((n, [m, c]) => n + (m & s ? c : 0), 0) / bits(s)));
    return most;
}

export async function loadEveryTeam(leagueId: number): Promise<EveryTeam | null> {
    const { data, error } = await supabase.rpc('every_team_league', { p_league: leagueId });
    if (error) throw error;
    if (!data) return null;
    return { kinds: data.kinds, fits: new Map(data.ids.map((id: number, i: number) => [id, data.masks[i]])) };
}

/** Null while it loads, when it didn't, and in leagues without a list. The database still checks everything. */
export function useEveryTeam(league: { id: number; everyTeam: string[] | null } | null | undefined): EveryTeam | null {
    const [et, setEt] = useState<EveryTeam | null>(null);
    const id = league?.everyTeam ? league.id : null;
    const key = league?.everyTeam?.join();
    useEffect(() => {
        setEt(null);
        if (id === null) return;
        let cancelled = false;
        loadEveryTeam(id).then(
            (x) => !cancelled && setEt(x),
            () => {}
        );
        return () => {
            cancelled = true;
        };
    }, [id, key]);
    return et;
}

/** Who fits each kind, for the form that makes a league. Null while it loads. */
export function useKinds(enabled: boolean): Record<string, number[]> | null {
    const [ids, setIds] = useState<Record<string, number[]> | null>(null);
    useEffect(() => {
        if (!enabled || ids) return;
        let cancelled = false;
        supabase.rpc('theme_gymnasts', { p_themes: [...KINDS.keys()] }).then(({ data }) => {
            if (!cancelled && data) setIds(data);
        });
        return () => {
            cancelled = true;
        };
    }, [enabled, ids]);
    return ids;
}
