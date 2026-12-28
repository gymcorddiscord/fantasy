import { announcement, type LeagueState } from '../../../supabase/functions/discord-league/message';
import type { League } from './api';
import type { TimeCommitment } from './discord';
import { slowDraftFinish, slowSeconds } from './slowDraft';

export interface PostDetails {
    pitch: string;
    timeCommitment: TimeCommitment;
    beginners: boolean;
    maxTeams: number;
    draftAt: Date | null;
    /** Seconds a pick, in a live draft. */
    seconds?: number;
}

function slowPlan(start: Date, picks: number) {
    const end = slowDraftFinish();
    return { finish_by: end.toISOString(), seconds: slowSeconds(start, end, picks) };
}

/** The post exactly as the bot would write it: both use the same file, so the preview can't drift from the real thing. */
export function previewPost(league: League, teams: number, hostName: string, post: PostDetails) {
    const state: LeagueState = {
        league: {
            id: league.id,
            name: league.name,
            join_code: '',
            theme_text: league.themeText,
            draft_style: league.draftStyle,
            draft_order: league.draftOrder,
            random_draft_order: league.randomDraftOrder,
            pool_limit: league.poolLimit,
            hard_mode: league.hardMode,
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
            other_trade_rules: league.otherTradeRules,
            format: league.format,
            side_names: league.sideNames,
            placed_by: league.placedBy,
            max_teams: post.maxTeams,
            slow_draft: league.slowDraft
        },
        slow: league.slowDraft && league.autodraftStartAt ? slowPlan(new Date(league.autodraftStartAt), league.rosterSize * post.maxTeams) : null,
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
            channel_id: null,
            given_access: [],
            draft_at: post.draftAt?.toISOString() ?? null
        }
    };
    return announcement(state, '', null);
}
