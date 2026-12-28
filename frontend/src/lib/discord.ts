import { useEffect, useState } from 'react';
import type { League } from './api';
import { IS_TEST_SITE, lockAt, seasonFor } from './season';
import { supabase } from './supabase';

/** The channel each site posts in. The bot decides; this is what the site calls it. */
export const DISCORD_CHANNEL = IS_TEST_SITE ? '#fantasy-test' : '#fantasy';

let postingOn: Promise<boolean> | null = null;

/** Announcing can be switched off in the database (discord_settings). If we can't tell, it's off. */
export function useDiscordPosting(): boolean {
    const [on, setOn] = useState(false);
    useEffect(() => {
        let gone = false;
        postingOn ??= Promise.resolve(supabase.rpc('discord_posting_on', { p_test: IS_TEST_SITE })).then(({ data, error }) => {
            if (error) postingOn = null; // ask again next time
            return data === true;
        });
        postingOn.then((v) => !gone && setOn(v)).catch(() => {});
        return () => {
            gone = true;
        };
    }, []);
    return on;
}

export type TimeCommitment = 'Low' | 'Normal' | 'High';

export interface LeagueDiscord {
    pitch: string;
    timeCommitment: TimeCommitment;
    beginners: boolean;
    isUp: boolean;
    postUrl: string | null;
    guildId: string | null;
    channelId: string | null;
    /** When a league that drafts outside the site holds its draft, if the host said. */
    draftAt: string | null;
}

/** Leagues that draft on this site can be posted until they draft. Ones that draft elsewhere, until the season starts. */
export function canAnnounce(league: Pick<League, 'draftStyle' | 'autodraftStartAt' | 'autodraftCompletedAt'>, now: Date): boolean {
    if (league.draftStyle === 'previously_drafted') return now.getTime() < lockAt(seasonFor(now), 1).getTime();
    return (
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
        channelId: data.channel_id,
        draftAt: data.draft_at ?? null
    };
}

export const discordChannelUrl = (d: LeagueDiscord | null) => (d?.guildId && d.channelId ? `https://discord.com/channels/${d.guildId}/${d.channelId}` : null);

async function callBot(body: Record<string, unknown>): Promise<void> {
    const { error } = await supabase.functions.invoke('discord-league', { body });
    if (!error) return;
    const reply = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(reply?.error ?? "Couldn't reach Discord. Try again in a minute.");
}

export interface LeaguePost {
    pitch: string;
    timeCommitment: TimeCommitment;
    beginners: boolean;
    maxTeams: number;
    /** Make a private channel for the league, if it doesn't have one. */
    channel: boolean;
    /** Only for drafts outside the site. */
    draftAt: Date | null;
}
export const postLeague = (leagueId: number, p: LeaguePost) => callBot({ action: 'post', leagueId, ...p, draftAt: p.draftAt?.toISOString() ?? null });

export const removePost = (leagueId: number) => callBot({ action: 'remove', leagueId });

/** Makes the private channel a slow draft needs, if the league doesn't have one. */
export const openLeagueChannel = (leagueId: number) => callBot({ action: 'channel', leagueId });

/** After someone joins or leaves, or the rules change: the bot updates the post and the league's channel. Never holds up the page. */
export function syncDiscord(leagueId: number): void {
    callBot({ action: 'sync', leagueId }).catch(() => {});
}

/** After a pick in a slow draft: the bot says who's up next right away. If this call gets lost, its check every minute says it. */
export function tellTurnNow(): void {
    callBot({ action: 'turns' }).catch(() => {});
}
