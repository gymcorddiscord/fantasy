import { useEffect, useState } from 'react';
import { Button, DateTimePicker, Dialog, SegmentedToggle, TextField } from 'gymcord-design-system';
import { League } from '../lib/api';
import { DISCORD_CHANNEL, LeagueDiscord, postLeague, removePost, TimeCommitment } from '../lib/discord';
import { mostTeams, poolWords } from '../lib/draftPool';
import { formatLock, lockAt } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { useNoStrayClose } from '../lib/useNoStrayClose';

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

/** Posts a league on Discord. The rules come from the league, so the host only adds what the site can't know. */
export function AnnounceDialog({
    league,
    teamCount,
    discord,
    onClose,
    onDone
}: {
    league: League;
    teamCount: number;
    discord: LeagueDiscord | null;
    onClose: () => void;
    onDone: (message: string) => void;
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
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Only the X and Cancel close this form.
    useNoStrayClose(true, { escapeCloses: false });
    useEffect(() => {
        drafts.set(draftKey, { pitch, time, beginners, teams, channel, hasDraftTime, draftAt });
    }, [draftKey, pitch, time, beginners, teams, channel, hasDraftTime, draftAt]);

    const total = Number(teams);
    const fewest = Math.max(2, teamCount + 1);
    const teamsOk = Number.isInteger(total) && total >= fewest && total <= most;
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

    async function run(work: () => Promise<void>, message: string) {
        setBusy(true);
        setError(null);
        try {
            await work();
            drafts.delete(draftKey);
            onDone(message);
        } catch (e) {
            setError((e as Error).message);
            setBusy(false);
        }
    }

    return (
        <Dialog
            open
            size="lg"
            onClose={busy ? () => {} : onClose}
            title={isUp ? 'Edit Discord post' : 'Announce on Discord'}
            actions={
                <>
                    {isUp ? (
                        <Button variant="tertiary" disabled={busy} onClick={() => run(() => removePost(league.id), 'Post taken down')}>
                            Take it down
                        </Button>
                    ) : (
                        <Button variant="tertiary" disabled={busy} onClick={onClose}>
                            Cancel
                        </Button>
                    )}
                    <Button
                        disabled={busy || !pitch.trim() || pitchLeft < 0 || !teamsOk || Boolean(draftTimeError)}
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
                                isUp ? 'Discord post updated' : `Posted to ${DISCORD_CHANNEL}`
                            )
                        }
                    >
                        {busy ? 'Working' : isUp ? 'Save changes' : `Post to ${DISCORD_CHANNEL}`}
                    </Button>
                </>
            }
        >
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
                    error={teams && !teamsOk ? `${fewest > most ? `There’s no room for more teams: the draft pool is ${poolWords(league.poolLimit)}.` : `Pick ${fewest} to ${most}${most < 50 ? `, because the draft pool is ${poolWords(league.poolLimit)}` : ''}.`} ${teamCount} ${teamCount === 1 ? 'team has' : 'teams have'} joined.` : undefined}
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
                        <p className="ls-fine">The bot makes it on the Gymcord Discord and adds everyone who joins.</p>
                    </div>
                )}
                <p className="ls-fine">
                    Your league's name, theme, {draftsElsewhere ? '' : 'draft time, '}trades, house rules and team format are filled in for you.
                    {!isUp && ` The post comes down when your league is full, or when ${draftsElsewhere && !draftTime ? 'Week 1 locks' : 'your draft starts'}.`}
                </p>
                {error && <p className="tr-error" role="alert">{error}</p>}
            </div>
        </Dialog>
    );
}
