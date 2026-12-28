import { useEffect, useState } from 'react';
import { Button, CheckIcon, DateTimePicker, Heading, SegmentedToggle, TextField } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { League } from '../lib/api';
import { useBackCloses } from '../lib/backButton';
import { DISCORD_CHANNEL, discordChannelUrl, fetchLeagueDiscord, LeagueDiscord, postLeague, removePost, TimeCommitment } from '../lib/discord';
import { previewPost } from '../lib/discordPreview';
import { mostTeams, poolLimitReason } from '../lib/draftPool';
import { formatName } from '../lib/groups';
import { formatLock, lockAt } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { supabase } from '../lib/supabase';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useNoStrayClose } from '../lib/useNoStrayClose';
import type { DraftView } from '../lib/useSharedDraft';
import { DiscordPreview } from './DiscordPreview';

const PITCH_MAX = 500;

/** What a host has filled in but not saved, by league and post, so closing the form doesn't lose it. Gone when the page reloads. */
interface Draft {
    pitch: string;
    time: TimeCommitment;
    beginners: boolean;
    teams: string;
    /** The league's limit when `teams` was typed. League settings may have changed it since. */
    maxTeams: number | null;
    channel: boolean;
    hasDraftTime: string;
    draftAt: Date;
}
const drafts = new Map<string, Draft>();

/** 8 PM tomorrow, as a starting point for a draft time. */
function nextEvening(now: Date): Date {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 20);
}

/** How long a live draft gives each pick, which the post mentions. */
function usePickSeconds(league: League): number | undefined {
    const [seconds, setSeconds] = useState<number>();
    const live = league.draftStyle === 'live';
    useEffect(() => {
        if (!live) return;
        let gone = false;
        supabase.rpc('live_draft_sync', { p_league: league.id, p_have: 0, p_undos: 0, p_here: false }).then(({ data }) => {
            if (!gone && data) setSeconds((data as DraftView).seconds);
        });
        return () => {
            gone = true;
        };
    }, [league.id, live]);
    return seconds;
}

/** Posts a league on Discord. The host said everything when they created it, so this opens on the finished post. Older leagues, and posts that are up, start with the form. */
export function AnnounceDialog({
    league,
    teamCount,
    hostName,
    discord,
    onClose,
    onDone
}: {
    league: League;
    teamCount: number;
    hostName: string;
    discord: LeagueDiscord | null;
    onClose: () => void;
    /** Something changed on Discord. No message when this dialog says so itself. */
    onDone: (message?: string) => void;
}) {
    const isUp = Boolean(discord?.isUp);
    const season = useSeason();
    const draftKey = `${league.id} ${isUp ? 'edit' : 'new'}`;
    const kept = drafts.get(draftKey);
    const [pitch, setPitch] = useState(kept?.pitch ?? discord?.pitch ?? '');
    const [time, setTime] = useState<TimeCommitment>(kept?.time ?? discord?.timeCommitment ?? 'Normal');
    const [beginners, setBeginners] = useState(kept?.beginners ?? (!discord?.answered || discord.beginners));
    const [teams, setTeams] = useState(kept && kept.maxTeams === league.maxTeams ? kept.teams : String(league.maxTeams ?? 8));
    const [most, setMost] = useState(50);
    useEffect(() => {
        mostTeams(league).then(setMost, () => {});
    }, [league]);
    // Only asked while there's no channel, so a post that's up without one means the host said no. A slow draft always gets one.
    const [channel, setChannel] = useState(league.slowDraft || (kept?.channel ?? !isUp));
    // The site knows the draft time, unless the league drafts somewhere else.
    const draftsElsewhere = league.draftStyle === 'previously_drafted';
    const [hasDraftTime, setHasDraftTime] = useState(kept?.hasDraftTime ?? (discord?.draftAt ? 'Pick a time' : 'Not set yet'));
    const [draftAt, setDraftAt] = useState(() => kept?.draftAt ?? (discord?.draftAt ? new Date(discord.draftAt) : nextEvening(season.now)));
    const phone = useMediaQuery(MOBILE_QUERY);
    const written = !isUp && Boolean(discord?.answered);
    // Only the finished post. While it's being changed, a phone shows the form by itself and a bigger screen shows both.
    const [previewing, setPreviewing] = useState(written && !kept);
    const [formSeen, setFormSeen] = useState(!previewing);
    const [postedAs, setPostedAs] = useState<LeagueDiscord | null>(null);
    const [posted, setPosted] = useState(false);
    const seconds = usePickSeconds(league);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Only the X and Cancel close this form.
    useNoStrayClose(true, { escapeCloses: false });
    useEffect(() => {
        drafts.set(draftKey, { pitch, time, beginners, teams, maxTeams: league.maxTeams, channel, hasDraftTime, draftAt });
    }, [draftKey, pitch, time, beginners, teams, league.maxTeams, channel, hasDraftTime, draftAt]);

    const total = Number(teams);
    const fewest = Math.max(2, teamCount + 1);
    const evenOnly = league.format !== 'solo';
    const teamsOk = Number.isInteger(total) && total >= fewest && total <= most && !(evenOnly && total % 2 === 1);
    const draftTime = draftsElsewhere && hasDraftTime === 'Pick a time' ? draftAt : null;
    const week1Lock = lockAt(season.season, 1);
    const draftTimeError = !draftTime
        ? null
        : draftTime.getTime() <= season.now.getTime()
          ? "Pick a time that hasn't passed."
          : draftTime.getTime() > week1Lock.getTime()
            ? `Pick a time before Week 1 locks, ${formatLock(week1Lock)}.`
            : null;
    const pitchLeft = PITCH_MAX - pitch.trim().length;

    const ready = pitchLeft >= 0 && teamsOk && !draftTimeError;
    // From the finished post, Back closes this. From the form, it goes back to the form.
    useBackCloses(phone && previewing && formSeen && !posted, () => !busy && setPreviewing(false));
    const showForm = !previewing;
    const showPreview = !phone || previewing;
    const makesChannel = !discord?.channelId && channel;

    async function run(work: () => Promise<void>, message?: string) {
        setBusy(true);
        setError(null);
        try {
            await work();
            drafts.delete(draftKey);
            if (message) return onDone(message);
            // It's posted either way: without this, the page only misses its links.
            setPostedAs(await fetchLeagueDiscord(league.id).catch(() => null));
            setPosted(true);
        } catch (e) {
            setError((e as Error).message);
            setBusy(false);
        }
    }

    if (posted) {
        const channelUrl = discordChannelUrl(postedAs);
        return (
            <Dialog open size="lg" ariaLabel="Posted on Discord" onClose={() => onDone()}>
                <div className="af af--one">
                    <div className="af__done">
                        <span className="create-success__check">
                            <CheckIcon size={28} />
                        </span>
                        <Heading level={2}>{league.name} is in {DISCORD_CHANNEL}</Heading>
                        <ul className="af__what">
                            <li>People tap Join league on the post, then set up a team here. The post keeps count of the spots left.</li>
                            {channelUrl && <li>Your private league channel is ready. Everyone who joins is added to it.</li>}
                            <li>To change the post or take it down, go to League info.</li>
                        </ul>
                        {postedAs?.postUrl && (
                            <a className="gds-button gds-button--primary" href={postedAs.postUrl} target="_blank" rel="noreferrer">
                                See my post on Discord
                            </a>
                        )}
                        <Button variant="secondary" onClick={() => onDone()}>
                            Done
                        </Button>
                    </div>
                </div>
            </Dialog>
        );
    }

    return (
        <Dialog
            open
            size="lg"
            onClose={busy ? () => {} : onClose}
            title={isUp ? 'Edit Discord post' : previewing ? 'Your Discord post' : `Post in ${DISCORD_CHANNEL}`}
            actions={
                <>
                    {previewing ? (
                        <Button variant="tertiary" disabled={busy} onClick={() => {
                                setPreviewing(false);
                                setFormSeen(true);
                            }}>
                            {isUp ? 'Back' : 'Change something'}
                        </Button>
                    ) : isUp ? (
                        <Button variant="tertiary" disabled={busy} onClick={() => run(() => removePost(league.id), 'Post taken down')}>
                            Take it down
                        </Button>
                    ) : (
                        <Button variant="tertiary" disabled={busy} onClick={onClose}>
                            Cancel
                        </Button>
                    )}
                    {phone && !previewing ? (
                        <Button disabled={busy || !ready} onClick={() => setPreviewing(true)}>
                            See my post
                        </Button>
                    ) : (
                        <Button
                            disabled={busy || !ready}
                            onClick={() =>
                                run(
                                    () =>
                                        postLeague(league.id, {
                                            pitch: pitch.trim(),
                                            timeCommitment: time,
                                            beginners,
                                            maxTeams: total,
                                            channel,
                                            draftAt: draftTime
                                        }),
                                    isUp ? 'Discord post updated' : undefined
                                )
                            }
                        >
                            {busy ? 'Working' : isUp ? 'Save changes' : `Post to ${DISCORD_CHANNEL}`}
                        </Button>
                    )}
                </>
            }
        >
            <div className={previewing ? 'af af--one' : 'af'}>
                {!isUp && showForm && (
                    <p className="af__intro">
                        <strong>You're allowed to post here.</strong> Any league host can, with no training or special role. Nothing goes up until you tap Post to {DISCORD_CHANNEL}.
                    </p>
                )}
                {showForm && (
                    <div className="ls-section">
                        <TextField
                            label="Describe your league (optional)"
                            value={pitch}
                            onChange={setPitch}
                            multiline
                            rows={3}
                            placeholder="What makes your league fun?"
                            error={pitchLeft < 0 ? `${-pitchLeft} characters too long` : undefined}
                        />
                        <div className="ls-field">
                            <span className="ls-label">Time commitment</span>
                            <SegmentedToggle
                                size="sm"
                                value={time}
                                onChange={setTime}
                                options={(['Low', 'Normal', 'High'] as TimeCommitment[]).map((v) => ({ value: v, label: v }))}
                            />
                        </div>
                        <label className="ls-check">
                            <input type="checkbox" checked={beginners} onChange={(e) => setBeginners(e.target.checked)} />
                            Good for beginners
                        </label>
                        {draftsElsewhere && (
                            <div className="ls-field">
                                <span className="ls-label">Draft time</span>
                                <SegmentedToggle
                                    size="sm"
                                    value={hasDraftTime}
                                    onChange={setHasDraftTime}
                                    options={['Not set yet', 'Pick a time'].map((v) => ({ value: v, label: v }))}
                                />
                                {hasDraftTime === 'Pick a time' && <DateTimePicker label="Your draft, in your time" value={draftAt} onChange={setDraftAt} />}
                                {draftTimeError && <p className="tr-error" role="alert">{draftTimeError}</p>}
                            </div>
                        )}
                        <TextField
                            label="Teams in the league"
                            value={teams}
                            onChange={(v) => setTeams(v.replace(/\D/g, '').slice(0, 2))}
                            error={teams && !teamsOk && evenOnly && total % 2 === 1 && total >= fewest && total <= most ? `${formatName(league.format)} needs an even number of teams.` : teams && !teamsOk ? `${fewest > most ? `There's no room for more teams: ${poolLimitReason(league.poolLimit)}.` : `Pick ${fewest} to ${most}${most < 50 ? `, because ${poolLimitReason(league.poolLimit)}` : ''}.`} ${teamCount} ${teamCount === 1 ? 'team has' : 'teams have'} joined.` : undefined}
                        />
                        {!discord?.channelId && !league.slowDraft && (
                            <label className="ls-check">
                                <input type="checkbox" checked={channel} onChange={(e) => setChannel(e.target.checked)} />
                                <span>
                                    Make a private league channel
                                    <span className="ls-fine">Only people in your league can see it. The bot adds them when they join.</span>
                                </span>
                            </label>
                        )}
                        {!phone && error && <p className="tr-error" role="alert">{error}</p>}
                    </div>
                )}
                {showPreview && (
                    <div className="af__preview">
                        <span className="ls-label">What people in {DISCORD_CHANNEL} will see</span>
                        <DiscordPreview post={previewPost(league, teamCount, hostName, { pitch: pitch.trim(), timeCommitment: time, beginners, maxTeams: teamsOk ? total : league.maxTeams ?? 8, draftAt: draftTime, seconds, privateChannel: Boolean(discord?.channelId) || makesChannel })} />
                        <ul className="af__what">
                            <li>It doesn't ping anyone.</li>
                            {makesChannel && <li>Your league gets a private channel. People are added when they join.</li>}
                            <li>
                                It comes down by itself when your league is full or {draftsElsewhere && !draftTime ? 'Week 1 locks' : 'your draft starts'}. You can edit it or take it down any time.
                            </li>
                        </ul>
                        {phone && error && <p className="tr-error" role="alert">{error}</p>}
                    </div>
                )}
            </div>
        </Dialog>
    );
}
