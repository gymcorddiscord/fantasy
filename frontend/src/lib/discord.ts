import type { League } from './api';
import { IS_TEST_SITE } from './season';
import { supabase } from './supabase';

/** Test site only until the bot is ready for the live fantasy channel. */
export const DISCORD_POSTS = IS_TEST_SITE;

export type TimeCommitment = 'Low' | 'Normal' | 'High';

export interface LeagueDiscord {
    pitch: string;
    timeCommitment: TimeCommitment;
    beginners: boolean;
    isUp: boolean;
    postUrl: string | null;
    guildId: string | null;
    channelId: string | null;
}

/** Leagues that draft on this site can be posted until they draft. */
export function canAnnounce(league: Pick<League, 'draftStyle' | 'autodraftStartAt' | 'autodraftCompletedAt'>, now: Date): boolean {
    return (
        DISCORD_POSTS &&
        league.draftStyle !== 'previously_drafted' &&
        !league.autodraftCompletedAt &&
        Boolean(league.autodraftStartAt) &&
        new Date(league.autodraftStartAt!).getTime() > now.getTime()
    );
}

export async function fetchLeagueDiscord(leagueId: number): Promise<LeagueDiscord | null> {
    const { data, error } = await supabase.from('league_discord').select('*').eq('league_id', leagueId).maybeSingle();
    if (error || !data) return null;
    return {
        pitch: data.pitch,
        timeCommitment: data.time_commitment,
        beginners: data.beginners,
        isUp: Boolean(data.post_message_id),
        postUrl: data.post_message_id ? `https://discord.com/channels/${data.guild_id}/${data.post_channel_id}/${data.post_message_id}` : null,
        guildId: data.guild_id,
        channelId: data.channel_id
    };
}

export const discordChannelUrl = (d: LeagueDiscord | null) => (d?.guildId && d.channelId ? `https://discord.com/channels/${d.guildId}/${d.channelId}` : null);

async function callBot(body: Record<string, unknown>): Promise<void> {
    const { error } = await supabase.functions.invoke('discord-league', { body });
    if (!error) return;
    const reply = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(reply?.error ?? "Couldn't reach Discord. Try again in a minute.");
}

export const postLeague = (leagueId: number, p: { pitch: string; timeCommitment: TimeCommitment; beginners: boolean; maxTeams: number }) =>
    callBot({ action: 'post', leagueId, ...p });

export const removePost = (leagueId: number) => callBot({ action: 'remove', leagueId });

/** After someone joins or leaves, or the rules change: the bot updates the post and the league's channel. Never holds up the page. */
export function syncDiscord(leagueId: number): void {
    if (DISCORD_POSTS) callBot({ action: 'sync', leagueId }).catch(() => {});
}
