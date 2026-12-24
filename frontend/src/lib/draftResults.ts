/**
 * How an autodraft was picked. The database logs every autodraft pick as it
 * happens (league_transaction_items, in id order), so results stay the same
 * after later trades and waivers.
 */
import { GYMNAST_SELECT, toGymnast, type Gymnast } from './api';
import { loadDraftListIds } from './draftList';
import { ONE_PER_SCHOOL, PoolLimit, siteChoice } from './draftPool';
import { supabase } from './supabase';

export interface DraftResultPick {
    /** 1 for the first pick of the draft. */
    overall: number;
    round: number;
    /** Null if the team has since left the league. */
    memberId: number | null;
    /** The team's name on draft day. */
    teamName: string;
    gymnast: Gymnast;
}

export interface DraftResults {
    draftedAt: string;
    picks: DraftResultPick[];
}

const PAGE = 1000;

/** Null when the league has no autodraft on record. */
export async function fetchDraftResults(leagueId: number): Promise<DraftResults | null> {
    const { data: tx, error } = await supabase
        .from('league_transactions')
        .select('id, created_at')
        .eq('league_id', leagueId)
        .eq('kind', 'autodraft')
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
    if (error) throw error;
    if (!tx) return null;

    const rows: any[] = [];
    for (;;) {
        const { data, error: err } = await supabase
            .from('league_transaction_items')
            .select(`id, league_member_id, team_name, gymnasts ( ${GYMNAST_SELECT} )`)
            .eq('transaction_id', tx.id)
            .eq('action', 'add')
            .order('id')
            .range(rows.length, rows.length + PAGE - 1);
        if (err) throw err;
        rows.push(...(data ?? []));
        if ((data ?? []).length < PAGE) break;
    }

    // Each team picks once a round, so a team coming up again starts the next one.
    // This holds for every draft order.
    let round = 1;
    let seen = new Set<string>();
    const picks = rows.map((r, i): DraftResultPick => {
        const team = r.league_member_id != null ? String(r.league_member_id) : `left:${r.team_name}`;
        if (seen.has(team)) {
            round += 1;
            seen = new Set();
        }
        seen.add(team);
        return { overall: i + 1, round, memberId: r.league_member_id, teamName: r.team_name, gymnast: toGymnast(r.gymnasts) };
    });
    return { draftedAt: tx.created_at, picks };
}

/** Gymnast ids on a team's draft list, best first. The database only returns the signed-in player's own list. */
export const fetchDraftListIds = loadDraftListIds;

/** Why each of a team's picks was made, in words, keyed by gymnast id. */
export function explainPicks(picks: DraftResultPick[], memberId: number, list: number[], poolLimit: PoolLimit = null, hardMode = false): Map<number, string> {
    const out = new Map<number, string>();
    const takenBy = new Map<number, DraftResultPick>();
    // Listed gymnasts another team got first, already mentioned on an earlier pick.
    const told = new Set<number>();
    for (const p of picks) {
        if (p.memberId === memberId) {
            const at = list.indexOf(p.gymnast.id);
            if (at >= 0) {
                const lost = list
                    .slice(0, at)
                    .map((id) => takenBy.get(id))
                    .filter((t): t is DraftResultPick => Boolean(t && t.memberId !== memberId && !told.has(t.gymnast.id)));
                lost.forEach((t) => told.add(t.gymnast.id));
                const first = lost[0];
                const ranks = lost.map((t) => list.indexOf(t.gymnast.id) + 1);
                out.set(
                    p.gymnast.id,
                    `Number ${at + 1} on your list.` +
                        (lost.length === 1
                            ? ` ${first.teamName} already had your number ${ranks[0]}, ${first.gymnast.firstName} ${first.gymnast.lastName}.`
                            : lost.length === 2
                              ? ` Other teams already had your numbers ${ranks[0]} and ${ranks[1]}.`
                              : lost.length > 2
                                ? ` Other teams already had ${lost.length} more gymnasts you ranked higher.`
                                : '')
                );
            } else {
                out.set(
                    p.gymnast.id,
                    list.length === 0
                        ? `You didn't have a draft list, so you got ${siteChoice(poolLimit, hardMode)}.`
                        : `${poolLimit === ONE_PER_SCHOOL ? 'No one on your list was left from a school you didn’t have' : 'No one was left on your list'}, so you got ${siteChoice(poolLimit, hardMode)}.`
                );
            }
        }
        takenBy.set(p.gymnast.id, p);
    }
    return out;
}
