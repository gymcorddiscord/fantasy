import { useEffect, useState } from 'react';
import type { League, LeagueMembership } from './api';
import { askDrafts } from './draftsOn';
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
    /** The league's Google Sheet, for people in the league. */
    draftLink: string | null;
    /** The draft was over before the league was created. */
    alreadyDrafted: boolean;
    /** The host has filled in the details above, so posting doesn't have to ask. */
    answered: boolean;
    /** It has been on Discord at some point. */
    wasPosted: boolean;
}

/** Leagues that draft on this site can be posted until they draft. Ones that draft elsewhere, until the season starts. */
export function canAnnounce(league: Pick<League, 'draftStyle' | 'autodraftStartAt' | 'autodraftCompletedAt' | 'startWhenFull'>, now: Date): boolean {
    if (league.draftStyle === 'previously_drafted') return now.getTime() < lockAt(seasonFor(now), 1).getTime();
    return (
        !league.autodraftCompletedAt &&
        (league.autodraftStartAt ? new Date(league.autodraftStartAt).getTime() > now.getTime() : league.startWhenFull)
    );
}

/** It's for more than one player, nobody has posted it yet, and there's still room. No limit counts as more than one. */
export const needsPost = (league: Pick<League, 'maxTeams'>, post: LeagueDiscord | null, teams: number): boolean =>
    league.maxTeams !== 1 && !post?.wasPosted && !post?.alreadyDrafted && (league.maxTeams == null || teams < league.maxTeams);

/**
 * For the More menu: whether the host can post this league now, or change a post that's up. Null when there's nothing to offer: it isn't
 * theirs, it's full, for one player, or has drafted. Closing "Looking for players?" doesn't matter here. Asked again each time the menu opens.
 */
export function usePostOption(host: LeagueMembership | undefined, now: Date, menuOpen: boolean): 'post' | 'edit' | null {
    const on = useDiscordPosting();
    const [option, setOption] = useState<'post' | 'edit' | null>(null);
    const may = on && host !== undefined && !host.full && host.league.maxTeams !== 1 && canAnnounce(host.league, now);
    const league = host?.leagueId;
    // A league that drafts elsewhere has drafted once its host has a roster.
    const team = host?.league.draftStyle === 'previously_drafted' ? host.id : null;
    useEffect(() => {
        if (!may || host === undefined) return;
        let gone = false;
        // The host can start a live draft before its time, which only the draft itself knows.
        Promise.all([fetchLeagueDiscord(host.leagueId), askDrafts([host], now), team === null ? 0 : supabase.from('roster_gymnasts').select('id', { count: 'exact', head: true }).eq('league_member_id', team).then(({ count }) => count ?? 0)])
            .then(([post, drafts, picks]) => !gone && setOption((drafts.get(host.leagueId) ?? 'off') !== 'off' ? null : post?.isUp ? 'edit' : post?.alreadyDrafted || picks > 0 ? null : 'post'))
            .catch(() => {});
        return () => {
            gone = true;
        };
    }, [may, league, team, menuOpen]);
    return may ? option : null;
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
        draftAt: data.draft_at ?? null,
        draftLink: data.draft_link ?? null,
        alreadyDrafted: data.already_drafted === true,
        answered: data.answered === true,
        wasPosted: Boolean(data.posted_at)
    };
}

export const discordChannelUrl = (d: LeagueDiscord | null) => (d?.guildId && d.channelId ? `https://discord.com/channels/${d.guildId}/${d.channelId}` : null);

async function callBot(body: Record<string, unknown>): Promise<void> {
    const { error } = await supabase.functions.invoke('discord-league', { body });
    if (!error) return;
    const reply = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(reply?.error ?? "Couldn't reach Discord. Try again in a minute.");
}

/** What the host says about a league once, when they create it. Only what's in here changes. */
export interface LeagueDetails {
    pitch?: string;
    timeCommitment?: TimeCommitment;
    beginners?: boolean;
    draftAt?: Date | null;
    draftLink?: string;
    alreadyDrafted?: boolean;
}
export async function saveLeagueDetails(leagueId: number, d: LeagueDetails): Promise<void> {
    const patch = {
        pitch: d.pitch,
        time_commitment: d.timeCommitment,
        beginners: d.beginners,
        draft_at: d.draftAt === undefined ? undefined : (d.draftAt?.toISOString() ?? ''),
        draft_link: d.draftLink,
        already_drafted: d.alreadyDrafted
    };
    const { error } = await supabase.rpc('save_league_details', { p_league: leagueId, p_patch: patch, p_test: IS_TEST_SITE });
    if (error) throw error;
}

/** Null when a Google Sheets link is fine, or there isn't one. */
export const sheetLinkError = (link: string): string | null =>
    !link.trim() || (/^https:\/\/docs\.google\.com\/spreadsheets\/(u\/\d+\/)?d\/[\w-]+([/?#][^\s<>"]*)?$/.test(link.trim()) && !link.includes('..') && link.trim().length <= 500) ? null : 'Paste a Google Sheets link. It starts with https://docs.google.com/spreadsheets';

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

/** Makes the league's private channel without posting the league. A slow draft always needs one. */
export const openLeagueChannel = (leagueId: number) => callBot({ action: 'channel', leagueId });

/** After someone joins or leaves, or the rules change: the bot updates the post and the league's channel. Never holds up the page. */
export function syncDiscord(leagueId: number): void {
    callBot({ action: 'sync', leagueId }).catch(() => {});
}

/** After a pick in a slow draft: the bot says who's up next right away. If this call gets lost, its check every minute says it. */
export function tellTurnNow(): void {
    callBot({ action: 'turns' }).catch(() => {});
}
