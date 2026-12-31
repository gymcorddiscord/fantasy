import { League } from '../lib/api';
import { formatSummary } from '../lib/groups';
import { aliasRule } from '../lib/aliases';
import { isPreDraft } from '../lib/predraft';
import { hidesStats } from '../lib/hardMode';
import { oneEach, poolLabel } from '../lib/draftPool';
import { partnerSwapsOn } from '../lib/partnerSwaps';
import { oneOfEach } from '../lib/everyTeam';
import { formatIn, formatLock } from '../lib/season';
import { slowDraft } from '../lib/slowDraft';
import { tradeRulesSummary, waiverDayLabel } from '../lib/trades';
import { SAME_SCHOOL_RULE, sameSchool } from '../lib/sameSchool';
import { spinsForTrades, tradeWheelRule } from '../lib/tradeSpin';
import { readyOnly, WHEEL_LEAVES_OUT, WHEEL_RULE } from '../lib/wheel';
import { SeePool } from './PoolList';
import { SeeRounds } from './DraftRounds';
import { roundsRule, themesBy, themeTrades } from '../lib/roundThemes';
import '../styles/info.css';

/** The three numbers every league is about: how many you draft, how many go up, how many count. */
export function LeagueNumbers({ league }: { league: Pick<League, 'rosterSize' | 'upCount' | 'countScore'> }) {
    return (
        <section className="li-numbers" aria-label="League at a glance">
            <div>
                <strong>{league.rosterSize}</strong>
                <span>gymnasts per team</span>
            </div>
            <div>
                <strong>{league.upCount}</strong>
                <span>go up on each event</span>
            </div>
            <div>
                <strong>{league.countScore}</strong>
                <span>{league.countScore === 1 ? 'best score counts' : 'best scores count'}</span>
            </div>
        </section>
    );
}

/** What kind of draft it is, for someone who hasn't joined. */
function draftText(l: League): string {
    if (l.placeholders) return 'The draft is finished. Ask the league host to add your gymnasts.';
    if (l.draftStyle === 'previously_drafted') return 'Your league drafts outside this site, and then you add your gymnasts here.';
    if (l.autodraftCompletedAt) return `This league had ${l.slowDraft ? 'a slow draft' : l.draftStyle === 'live' ? 'a live draft' : 'an autodraft'}, and it’s finished.`;
    if (l.draftWheel) return `${l.slowDraft ? 'Slow' : 'Live'} wheelie draft. ${WHEEL_RULE[l.draftWheel]} ${readyOnly(l) ? `${WHEEL_LEAVES_OUT} ` : ''}${l.slowDraft ? slowDraft(l.draftWheel, l.slowSeconds) : 'Everyone comes to the site and takes turns.'}`;
    if (l.themesOwn) return `${l.slowDraft ? 'Slow' : 'Live'} wheelie draft. ${l.slowDraft ? slowDraft('school', l.slowSeconds) : 'Everyone comes to the site and takes turns.'}`;
    if (l.slowDraft) return `Slow draft. ${slowDraft(null, l.slowSeconds)}`;
    if (l.draftStyle === 'live') return 'Live draft. Everyone comes to the site and takes turns picking.';
    return 'Autodraft. You rank the gymnasts you want, and the site picks for every team.';
}

/** How a team can change after the draft. */
function changesText(l: League): string {
    return partnerSwapsOn(l) ? `${poolChanges(l)} Partners can also swap one gymnast for another, once a week.` : poolChanges(l);
}
function poolChanges(l: League): string {
    if (l.tradeMode !== 'waiver') return `${tradeRulesSummary(l).replaceAll(' · ', '. ').replace(/\.$/, '')}.`;
    const start = l.waiverStartWeek > 2 ? `, starting in Week ${l.waiverStartWeek}` : '';
    const swaps = !l.manualInjuryTrades ? '' : ` You can also ask the league host for a swap${l.anyReasonSwaps ? '' : l.seasonEndingOnly ? ' for a season-ending injury' : ' for an injury'}.`;
    return `${spinsForTrades(l) ? tradeWheelRule(true) : sameSchool(l) ? SAME_SCHOOL_RULE : 'You can add gymnasts from the draft pool.'} Waiver wire trades go through every ${waiverDayLabel(l.waiverProcessDay).replace(', ', ' at ').replace(/ (?=[AP]M\b)/, '\u00a0')}${start}.${swaps}`;
}

/** What you're playing for. */
function seasonText(l: League): string {
    const wins = l.format === 'solo' ? ' The highest total wins.' : '';
    return l.practiceAndDrop
        ? `Week ${l.firstWeek} is practice. After that your weekly scores add up, minus your lowest week.${wins}`
        : `Your weekly scores add up.${wins}`;
}

/** The line under the numbers, for someone new to "up" and "count". */
const eachWeek = (l: League) =>
    `Each week you put up to ${l.upCount} ${l.upCount === 1 ? 'gymnast' : 'gymnasts'} up on each event, and your ${l.countScore === 1 ? 'best score on each one counts' : `${l.countScore} best scores on each one count`}.`;

/**
 * A league's rules for someone deciding whether to join. All in view, with nothing to open.
 * Logged out there's no `teams`, and nothing the host typed or that needs a login shows.
 */
export function LeagueRules({ league, now, teams, partnerName }: { league: League; now: number; teams?: number | null; /** Whose partner link this is. */ partnerName?: string }) {
    const member = teams !== undefined;
    const drafting = !league.placeholders && league.draftStyle !== 'previously_drafted' && !league.autodraftCompletedAt;
    const drafts = Date.parse(league.autodraftStartAt ?? '');
    const startsIn = drafts ? formatIn(drafts - now) : '';
    const rows: [string, React.ReactNode][] = [['Draft', draftText(league)]];
    if (drafting) rows.push(['Draft time', drafts ? `${formatLock(new Date(drafts))}${startsIn && ` (${startsIn.replaceAll(' ', '\u00a0')})`}` : 'Not set yet']);
    if (member) rows.push(['Teams', league.maxTeams ? `${teams} of ${league.maxTeams} ${league.maxTeams === 1 ? 'spot' : 'spots'} taken` : `${teams} so far`]);
    if (league.format !== 'solo') rows.push(['Format', partnerName ? `Duel: teams of two. You’ll be partners with ${partnerName}, and your scores add up.` : formatSummary(member ? league : { ...league, sideNames: null })]);
    if (league.aliasMode) rows.push(['Aliases', aliasRule(!isPreDraft(league), league.tradeMode !== 'none')]);
    else if (hidesStats(league)) rows.push(['Hard mode', 'Gymnasts’ stats are hidden until the draft ends.']);
    if (league.poolLimit) rows.push(['Draft pool', <>{poolLabel(league.poolLimit)}{oneEach(league.poolLimit) ? ' on each team' : ''} {member && <SeePool limit={league.poolLimit} />}</>]);
    if (league.everyTeam) rows.push(['Every team has', `One of each: ${oneOfEach(league.everyTeam)}. Waivers and trades follow this too.`]);
    if (league.roundThemes) rows.push([league.themesOwn ? 'Themes' : 'Theme rounds', <>{member ? <SeeRounds themes={league.roundThemes} by={themesBy(league)} size={league.rosterSize} /> : roundsRule(themesBy(league))}{league.tradeMode !== 'none' && ` ${themeTrades(themesBy(league))}`}</>]);
    rows.push([league.tradeMode === 'waiver' ? 'Waivers' : 'Trades', changesText(league)]);
    rows.push(['Season', seasonText(league)]);
    if (league.format === 'solo' && league.removeInactive && league.tradeMode !== 'none') rows.push(['No lineup', 'A team with no lineup 3 weeks in a row is removed.']);
    if (member && league.themeText) rows.push(['Theme', league.themeText]);
    if (member && league.otherTradeRules) rows.push(['House rules', league.otherTradeRules]);
    return (
        <div className="join-rules">
            <LeagueNumbers league={league} />
            <p>{eachWeek(league)}</p>
            <dl>
                {rows.map(([label, text]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{text}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
