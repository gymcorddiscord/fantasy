import { useState } from 'react';
import { Button, Dialog, SegmentedToggle, TextField } from 'gymcord-design-system';
import { League } from '../lib/api';
import { LeagueDiscord, postLeague, removePost, TimeCommitment } from '../lib/discord';
import { IS_TEST_SITE } from '../lib/season';

const PITCH_MAX = 500;
const CHANNEL = IS_TEST_SITE ? '#fantasy-test' : '#fantasy';

/** Posts an autodraft or live draft league on Discord. The rules come from the league, so the host only adds what the site can't know. */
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
    const [pitch, setPitch] = useState(discord?.pitch ?? '');
    const [time, setTime] = useState<TimeCommitment>(discord?.timeCommitment ?? 'Normal');
    const [beginners, setBeginners] = useState(discord?.beginners ? 'Yes' : 'No');
    const [teams, setTeams] = useState(String(league.maxTeams ?? 8));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const total = Number(teams);
    const fewest = Math.max(2, teamCount + 1);
    const teamsOk = Number.isInteger(total) && total >= fewest && total <= 50;
    const pitchLeft = PITCH_MAX - pitch.trim().length;

    async function run(work: () => Promise<void>, message: string) {
        setBusy(true);
        setError(null);
        try {
            await work();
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
                        disabled={busy || !pitch.trim() || pitchLeft < 0 || !teamsOk}
                        onClick={() =>
                            run(
                                () => postLeague(league.id, { pitch: pitch.trim(), timeCommitment: time, beginners: beginners === 'Yes', maxTeams: total }),
                                isUp ? 'Discord post updated' : `Posted to ${CHANNEL}`
                            )
                        }
                    >
                        {busy ? 'Working' : isUp ? 'Save changes' : `Post to ${CHANNEL}`}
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
                <TextField
                    label="Total teams"
                    value={teams}
                    onChange={(v) => setTeams(v.replace(/\D/g, '').slice(0, 2))}
                    error={teams && !teamsOk ? `Pick ${fewest} to 50. ${teamCount} ${teamCount === 1 ? 'team has' : 'teams have'} joined.` : undefined}
                />
                <p className="ls-fine">
                    Your league's name, theme, draft time, trades, house rules and team format are filled in for you.
                    {!isUp && ' You also get a private league channel, and everyone who joins is added to it.'}
                </p>
                {error && <p className="tr-error" role="alert">{error}</p>}
            </div>
        </Dialog>
    );
}
