import type { Gymnast, LeagueMembership } from './api';
import { drawDraftImage, ordinal, type DraftImage } from './draftImage';
import { EVENTS, EVENT_LONG, EVENT_SHORT, Event, cellKey, fmtScore, type WeekBreakdown } from './lineups';
import { buildStandings, type LeagueTeam, type TeamWeek } from './standings';
import { schoolStripe } from '../components/DraftTeamArt';
import { EMPTY } from './teamReport';

/** A locked week of one team, as Lineups shows it. */
export interface PlayedWeek {
    week: number;
    /** Meets are still going on. */
    live: boolean;
    countScore: number;
    roster: Gymnast[];
    results: WeekBreakdown;
    /** She's up, and her score may still come. */
    pending: (g: Gymnast, e: Event) => boolean;
}

/** A score this far over her average is worth pointing out. */
const SURPRISE = 0.05;
const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** What the picture of a team's week says: its best moments, its score, and the scores that counted. */
export function weekReport({ week, live, countScore, roster, results, pending }: PlayedWeek, membership: LeagueMembership, teams: LeagueTeam[], weeks: Map<number, Map<number, TeamWeek>>): DraftImage {
    const { league } = membership;
    const practice = league.practiceAndDrop && week === league.firstWeek;
    const standings = buildStandings(teams, weeks, week, { firstWeek: league.firstWeek, practiceAndDrop: league.practiceAndDrop, live });
    const me = standings.find((r) => r.team.memberId === membership.id);
    const ranked = me && standings.filter((r) => (r.week?.scored ?? 0) > 0).length > 1;
    const eventRank = (e: Event) => (ranked ? standings.filter((r) => r3(r.week?.byEvent[e] ?? 0) > r3(results.events[e].total)).length + 1 : undefined);
    const stripe = (g: Gymnast) => schoolStripe(g.team).onDark;

    const counted = EVENTS.flatMap((e) =>
        roster.flatMap((g) => {
            const cell = results.cells.get(cellKey(g.id, e));
            return cell?.state === 'counted' ? [{ g, e, score: cell.score!, over: g.eventAverages[e] == null ? 0 : r3(cell.score! - g.eventAverages[e]!) }] : [];
        })
    );
    type Routine = (typeof counted)[number];
    const highlights: DraftImage['highlights'] = [];
    const add = (label: string, rs: Routine[], detail: string) => {
        const who = [...new Set(rs.map((r) => r.g))];
        const [g] = who;
        const oneSchool = who.every((x) => x.team.id === g.team.id);
        const lastNames = who.map((x) => x.lastName);
        const name = who.length === 1 ? `${g.firstName} ${g.lastName}` : who.length <= 3 ? listed(lastNames) : `${who.length} gymnasts`;
        highlights.push({ label, name, detail, team: oneSchool ? g.team : undefined, stripe: oneSchool ? stripe(g) : undefined });
    };
    const on = (rs: Routine[]) => `${fmtScore(rs[0].score)} on ${listed(EVENTS.filter((e) => rs.some((r) => r.e === e)).map((e) => EVENT_LONG[e].toLowerCase()))}`;

    // Everyone who tied for the best score gets a mention.
    const highest = Math.max(...counted.map((r) => r.score));
    const best = counted.filter((r) => r.score === highest);
    if (best.length > 0) add(highest >= 10 ? 'Perfect 10' : 'Best routine', best, on(best));
    const event = [...EVENTS].filter((e) => results.events[e].total > 0).sort((a, b) => (eventRank(a) ?? 0) - (eventRank(b) ?? 0) || results.events[b].total - results.events[a].total)[0];
    if (event) highlights.push({ label: 'Best event', name: EVENT_LONG[event], detail: fmtScore(results.events[event].total), rank: eventRank(event) });
    const surprise = counted.filter((r) => !best.includes(r) && r.over >= SURPRISE).sort((x, y) => y.over - x.over || y.score - x.score)[0] as Routine | undefined;
    if (surprise) add('Biggest surprise', [surprise], `${on([surprise])}, ${fmtScore(surprise.over)} above average`);
    // Practice doesn't count toward the season, and sides and pairs have their own standings.
    if (me && ranked && !practice && league.format === 'solo') {
        const moved = me.movement;
        const first = week === league.firstWeek + (league.practiceAndDrop ? 1 : 0);
        const change = first ? 'First week that counts' : me.prevRank === null ? `${fmtScore(me.total)} points` : moved === 0 ? 'Same as last week' : `${moved > 0 ? 'Up' : 'Down'} ${Math.abs(moved)} from last week`;
        highlights.push({ label: `Season standing${live ? ' so far' : ''}`, name: `${ordinal(me.rank)} of ${standings.length}`, detail: change });
    }

    // Only a win gets its margin: nobody wants to post how far behind they were.
    const behind = standings.filter((r) => r !== me).map((r) => r3(results.total - (r.week?.total ?? 0)));
    const margin = me?.weekRank === 1 && !live ? Math.min(...behind) : 0;
    const note = practice ? "Practice week, doesn't count" : !ranked ? undefined : margin > 0 ? `Won the week by ${fmtScore(margin)}` : `of ${standings.length} this week`;

    return {
        leagueName: `Week ${week} · ${league.name}`,
        teamName: membership.teamName,
        colors: [membership.teamColor1, membership.teamColor2],
        totalName: live ? 'Score so far' : 'Week score',
        total: { score: fmtScore(results.total), rank: ranked ? me.weekRank : undefined, note },
        highlights,
        events: EVENTS.map((e) => {
            const scores = counted.filter((r) => r.e === e).sort((a, b) => b.score - a.score);
            const coming = roster.filter((g) => !results.cells.has(cellKey(g.id, e)) && pending(g, e)).slice(0, countScore - scores.length);
            const empty = Math.max(0, countScore - scores.length - coming.length);
            return {
                name: EVENT_SHORT[e],
                score: results.events[e].total > 0 ? fmtScore(results.events[e].total) : '–',
                rank: results.events[e].total > 0 ? eventRank(e) : undefined,
                gymnasts: [...scores.map((r) => ({ name: r.g.lastName, detail: fmtScore(r.score), stripe: stripe(r.g) })), ...coming.map((g) => ({ name: g.lastName, detail: 'Not yet', stripe: stripe(g) })), ...Array.from({ length: empty }, () => ({ name: '–', detail: 'No score', stripe: EMPTY }))]
            };
        })
    };
}

export const drawWeek = (...args: Parameters<typeof weekReport>) => drawDraftImage(weekReport(...args));
