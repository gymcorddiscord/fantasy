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
    beginners: string;
    teams: string;
    channel: string;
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

/** Posts a league on Discord. The rules come from the league, so the host only adds what the site can't know. */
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
    const [beginners, setBeginners] = useState(kept?.beginners ?? (discord?.beginners ? 'Yes' : 'No'));
    const [teams, setTeams] = useState(kept?.teams ?? String(league.maxTeams ?? 8));
    const [most, setMost] = useState(50);
    useEffect(() => {
        mostTeams(league).then(setMost, () => {});
    }, [league]);
    // Only asked while there's no channel, so a post that's up without one means the host said no.
    const [channel, setChannel] = useState(kept?.channel ?? (isUp ? 'No' : 'Yes'));
    // The site knows the draft time, unless the league drafts somewhere else.
    const draftsElsewhere = league.draftStyle === 'previously_drafted';
    const [hasDraftTime, setHasDraftTime] = useState(kept?.hasDraftTime ?? (discord?.draftAt ? 'Pick a time' : 'Not set yet'));
    const [draftAt, setDraftAt] = useState(() => kept?.draftAt ?? (discord?.draftAt ? new Date(discord.draftAt) : nextEvening(season.now)));
    const phone = useMediaQuery(MOBILE_QUERY);
    // On a phone the preview is its own step, so nobody posts without seeing it. A bigger screen shows both at once.
    const [previewing, setPreviewing] = useState(false);
    const [postedAs, setPostedAs] = useState<LeagueDiscord | null>(null);
    const [posted, setPosted] = useState(false);
    const seconds = usePickSeconds(league);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Only the X and Cancel close this form.
    useNoStrayClose(true, { escapeCloses: false });
    useEffect(() => {
        drafts.set(draftKey, { pitch, time, beginners, teams, channel, hasDraftTime, draftAt });
    }, [draftKey, pitch, time, beginners, teams, channel, hasDraftTime, draftAt]);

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

    const ready = Boolean(pitch.trim()) && pitchLeft >= 0 && teamsOk && !draftTimeError;
    useBackCloses(phone && previewing && !posted, () => !busy && setPreviewing(false));
    const showForm = !phone || !previewing;
    const showPreview = !phone || previewing;
    const makesChannel = !discord?.channelId && channel === 'Yes';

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
            title={isUp ? 'Edit Discord post' : phone && previewing ? 'Your Discord post' : `Post in ${DISCORD_CHANNEL}`}
            actions={
                <>
                    {phone && previewing ? (
                        <Button variant="tertiary" disabled={busy} onClick={() => setPreviewing(false)}>
                            Back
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
                                            beginners: beginners === 'Yes',
                                            maxTeams: total,
                                            channel: channel === 'Yes',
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
            <div className="af">
                {!isUp && showForm && (
                    <p className="af__intro">
                        <strong>You're allowed to post here.</strong> Any league host can, with no training or special role. Nothing goes up until you tap Post to {DISCORD_CHANNEL}.
                    </p>
                )}
                {showForm && (
                    <div className="ls-section">
                        <TextField
                            label="Your pitch"
                            value={pitch}
                            onChange={setPitch}
                            multiline
                            rows={3}
                            placeholder={draftsElsewhere ? 'What makes your league fun, and where will you draft?' : 'What makes your league fun?'}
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
                        <div className="ls-field">
                            <span className="ls-label">Good for beginners?</span>
                            <SegmentedToggle
                                size="sm"
                                value={beginners}
                                onChange={setBeginners}
                                options={[
                                    { value: 'No', label: 'No' },
                                    { value: 'Yes', label: 'Yes' }
                                ]}
                            />
                        </div>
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
                            label="Total teams"
                            value={teams}
                            onChange={(v) => setTeams(v.replace(/\D/g, '').slice(0, 2))}
                            error={teams && !teamsOk && evenOnly && total % 2 === 1 && total >= fewest && total <= most ? `${formatName(league.format)} needs an even number of teams.` : teams && !teamsOk ? `${fewest > most ? `There's no room for more teams: ${poolLimitReason(league.poolLimit)}.` : `Pick ${fewest} to ${most}${most < 50 ? `, because ${poolLimitReason(league.poolLimit)}` : ''}.`} ${teamCount} ${teamCount === 1 ? 'team has' : 'teams have'} joined.` : undefined}
                        />
                        {!discord?.channelId && (
                            <div className="ls-field">
                                <span className="ls-label">Make a private league channel?</span>
                                <SegmentedToggle
                                    size="sm"
                                    value={channel}
                                    onChange={setChannel}
                                    options={[
                                        { value: 'No', label: 'No' },
                                        { value: 'Yes', label: 'Yes' }
                                    ]}
                                />
                                <p className="ls-fine">Only people in your league can see it. The bot adds them when they join.</p>
                            </div>
                        )}
                        {!phone && error && <p className="tr-error" role="alert">{error}</p>}
                    </div>
                )}
                {showPreview && (
                    <div className="af__preview">
                        <span className="ls-label">What people in {DISCORD_CHANNEL} will see</span>
                        <DiscordPreview
                            pitchHint="Your pitch goes here"
                            post={previewPost(league, teamCount, hostName, { pitch: pitch.trim(), timeCommitment: time, beginners: beginners === 'Yes', maxTeams: total, draftAt: draftTime, seconds })}
                        />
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
