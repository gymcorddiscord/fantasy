import { announcement, type LeagueState } from '../../../supabase/functions/discord-league/message';
import type { League } from './api';
import type { TimeCommitment } from './discord';
import { now } from './season';
import { slowDraftFinish, slowSeconds } from './slowDraft';

export interface PostDetails {
    pitch: string;
    timeCommitment: TimeCommitment;
    beginners: boolean;
    maxTeams: number;
    draftAt: Date | null;
    /** The league has a private channel, or gets one with this post. */
    privateChannel: boolean;
    /** Seconds a pick, in a live draft. */
    seconds?: number;
}

function slowPlan(start: Date, picks: number, own: number | null) {
    const end = slowDraftFinish();
    return { finish_by: end.toISOString(), seconds: own ?? slowSeconds(start, end, picks) };
}

/** What the post says about a league. The form that creates one has all of it before the league exists. */
export type PostedLeague = Pick<
    League,
    | 'name' | 'themeText' | 'draftStyle' | 'draftOrder' | 'randomDraftOrder' | 'poolLimit' | 'autodraftStartAt' | 'rosterSize' | 'upCount' | 'countScore' | 'tradeMode' | 'waiverProcessDay'
    | 'manualInjuryTrades' | 'seasonEndingOnly' | 'anyReasonSwaps' | 'waiverStartWeek' | 'otherTradeRules' | 'format' | 'sideNames' | 'placedBy' | 'hardMode' | 'slowDraft' | 'slowSeconds' | 'startWhenFull' | 'draftWheel' | 'wheelReadyOnly' | 'everyTeam' | 'roundThemes' | 'themesSpun' | 'themesOwn' | 'aliasMode'
> & Partial<Pick<League, 'tradeWheel' | 'practiceAndDrop' | 'firstWeek' | 'removeInactive' | 'waiverFirst'>>;

/** The post exactly as the bot would write it: both use the same file, so the preview can't drift from the real thing. */
export function previewPost(league: PostedLeague, teams: number, hostName: string, post: PostDetails) {
    const state: LeagueState = {
        league: {
            id: 0, // not in the post
            name: league.name,
            join_code: '',
            theme_text: league.themeText,
            draft_style: league.draftStyle,
            draft_order: league.draftOrder,
            random_draft_order: league.randomDraftOrder,
            pool_limit: league.poolLimit,
            hard_mode: league.hardMode,
            alias_mode: league.aliasMode,
            autodraft_start_at: league.autodraftStartAt,
            roster_size: league.rosterSize,
            up_count: league.upCount,
            count_score: league.countScore,
            trade_mode: league.tradeMode,
            waiver_process_day: league.waiverProcessDay,
            manual_injury_trades: league.manualInjuryTrades,
            season_ending_only: league.seasonEndingOnly,
            any_reason_swaps: league.anyReasonSwaps,
            waiver_start_week: league.waiverStartWeek,
            waiver_first: league.waiverFirst,
            other_trade_rules: league.otherTradeRules,
            format: league.format,
            side_names: league.sideNames,
            placed_by: league.placedBy,
            max_teams: post.maxTeams,
            slow_draft: league.slowDraft,
            start_when_full: league.startWhenFull,
            slow_seconds: league.slowSeconds,
            draft_wheel: league.draftWheel,
            wheel_ready_only: league.wheelReadyOnly,
            every_team: league.everyTeam,
            round_themes: league.roundThemes,
            themes_spun: league.themesSpun,
            trade_wheel: league.tradeWheel,
            themes_own: league.themesOwn,
            practice_and_drop: league.practiceAndDrop,
            first_week: league.firstWeek,
            remove_inactive: league.removeInactive
        },
        slow: league.slowDraft && (league.autodraftStartAt || league.startWhenFull) ? slowPlan(league.autodraftStartAt ? new Date(league.autodraftStartAt) : now(), league.rosterSize * post.maxTeams, league.slowSeconds) : null,
        host_name: hostName,
        host_discord_id: null,
        seconds: post.seconds ?? 60,
        teams,
        people: [],
        draft_over: false,
        live_channel_id: null,
        live_role_id: null,
        discord: {
            status: 'open',
            test: false,
            pitch: post.pitch,
            time_commitment: post.timeCommitment,
            beginners: post.beginners,
            post_channel_id: null,
            post_message_id: null,
            channel_id: post.privateChannel ? 'preview' : null,
            given_access: [],
            draft_at: post.draftAt?.toISOString() ?? null,
            answered: true
        }
    };
    return announcement(state, '', null);
}
