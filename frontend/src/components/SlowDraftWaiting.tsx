import { useState, type ReactNode } from 'react';
import { Button, ChatIcon, ClockIcon } from 'gymcord-design-system';
import type { League } from '../lib/api';
import type { DraftState } from '../lib/liveDraft';
import { autodraftDeadline, formatCountdownClock, formatLock, now } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { NOTICE, SHORTEST_TURN, slowSeconds, turnLength } from '../lib/slowDraft';
import { TurnTimeDropdown, TurnTimeNote } from './SlowDraftTime';
import { useNow } from '../lib/useNow';
import type { DraftControls } from '../lib/useSharedDraft';
import type { Wheel } from '../lib/wheel';
import { Dialog } from './Dialog';
import type { ThemesBy } from '../lib/roundThemes';
import { GuideActions, ThemeStep, WheelStep } from './WheelGuide';
import { DiscordChannelNote } from './DiscordChannelNote';
import { DraftIcon } from './DraftIcons';
import { ShareDraftLink } from './ShareDraftLink';
import '../styles/slow-draft.css';

/** The Draft tab while a slow draft is still ahead. It starts by itself and nobody has to be here. */

/** The host hears that time is running out this many days before everything has to be drafted. */
const HURRY_DAYS = 3;

export interface SlowTime {
    /** The most time a pick gets, once every spot is taken. Fewer teams get more. */
    seconds: number;
    /** The same if the host leaves it to the site. */
    workedOut: number;
    /** There's enough time for a slow draft. */
    fits: boolean;
    from: Date;
    teams: number;
    picks: number;
}

export function slowTime(s: DraftState, startAt: number | null, league: Pick<League, 'maxTeams'>): SlowTime {
    const teams = Math.max(s.teams.length, league.maxTeams ?? 0);
    const picks = teams * s.rounds;
    const from = Math.max(now().getTime(), startAt ?? 0);
    const workedOut = s.finishBy == null ? s.seconds : slowSeconds(new Date(from), new Date(s.finishBy), picks);
    return { teams, picks, from: new Date(from), workedOut, seconds: s.ownSeconds ?? workedOut, fits: workedOut >= SHORTEST_TURN };
}

/** What the host sees in the draft rules, where a live draft has its time per pick. */
export function SlowTimeField({ s, time, onChange }: { s: DraftState; time: SlowTime; onChange?: (seconds: number | null) => void }) {
    const canChoose = s.ownSeconds !== undefined && onChange && time.fits;
    return (
        <div className="ls-field">
            <span className="ls-label">Time for each pick</span>
            {canChoose ? <TurnTimeDropdown own={s.ownSeconds ?? null} workedOut={time.workedOut} onChange={onChange} /> : <strong>No more than {turnLength(time.seconds)}</strong>}
            <p className="tr-fine">
                {time.teams} teams with {s.rounds} gymnasts each is {time.picks} picks. {s.finishBy != null && <TurnTimeNote from={time.from} finish={new Date(s.finishBy)} picks={time.picks} own={s.ownSeconds ?? null} wheel={s.wheel} />}
            </p>
        </div>
    );
}

export function SlowDraftHero({ league, mine, startAt, draft, isHost, onSetTime, children }: { children?: ReactNode; league: League; mine: boolean; startAt: number | null; draft: DraftControls; isHost: boolean; onSetTime: () => void }) {
    const { s, busy } = draft;
    const season = useSeason();
    const [sure, setSure] = useState(false);
    const time = useNow();
    const whenFull = draft.whenFull ?? league.startWhenFull;
    const left = startAt === null ? null : startAt - time;
    const due = left !== null && left <= 0;
    /** Something keeps it from starting by itself, like a team without a side. */
    const late = left !== null && left < -2 * 60_000;
    const fits = slowTime(s, startAt, league).fits;
    const enough = s.teams.length >= 2;
    /** Nobody to take turns with. A live draft can be done by one person, but Versus and Duel can't. */
    const alone = isHost && mine && s.teams.length === 1 && league.format === 'solo';
    /** Open spots. The draft waits for them, unless the host starts it. */
    const open = Math.max(0, (league.maxTeams ?? 0) - s.teams.length);
    const waiting = open > 0 && (startAt === null ? whenFull : due);
    const hurry = waiting && autodraftDeadline().getTime() - time < HURRY_DAYS * 86_400_000;
    const canSetTime = startAt === null && !whenFull && season.now < autodraftDeadline();
    return (
        <section className="dw-hero" aria-label="Slow draft">
            <div className="dw-hero__stats">
                <div className="dw-hero__time">
                    <h1>{waiting ? 'Slow draft starts' : due || left === null ? 'Slow draft' : 'Slow draft starts in'}</h1>
                    <strong role="timer">{waiting ? 'When full' : left === null ? (whenFull ? 'Starting soon' : 'No time yet') : due ? "It's time" : formatCountdownClock(left)}</strong>
                </div>
                <div>
                    <h2>Teams in</h2>
                    <strong>{league.maxTeams ? `${s.teams.length} of ${league.maxTeams}` : s.teams.length}</strong>
                </div>
            </div>
            <p className="tr-meta">
                {startAt !== null && !due && `${formatLock(new Date(startAt))}. `}
                {waiting
                    ? `The draft starts ${NOTICE} minutes after the last spot is taken. `
                    : open > 0 && !due && startAt !== null ? 'If the league isn’t full by then, it waits until it is. '
                    : startAt === null && whenFull ? 'The league is full. It starts in a moment. '
                    : startAt === null
                    ? isHost ? 'Set a time, and the draft starts automatically then. ' : 'Your league host can set a time. '
                    : enough && fits && (!due ? 'It starts automatically. ' : !late ? 'It starts in a moment. ' : isHost ? 'It hasn’t started yet. Tap Start draft to see what’s missing. ' : 'It hasn’t started yet. Your league host can start it. ')}
                The bot tags you on Discord when it’s your turn, with a link to the draft room, so you don’t need to wait here.
            </p>
            {isHost && hurry && fits && (
                <p className="ld-slowno" role="alert">
                    {enough ? 'Start it soon with the teams you have, or the picks get short.' : 'Invite players soon, or the picks get short.'} Everything has to be drafted by {formatLock(autodraftDeadline())}.
                </p>
            )}
            <DiscordChannelNote league={league} isHost={isHost} primary={!sure && !canSetTime && enough} link={!sure} />
            {isHost && !enough && (
                <p className="tr-meta">
                    {alone
                        ? "You're the only one in this league. Invite players, or make it a live draft and play by yourself."
                        : 'You need at least two players to draft. Invite them first.'}
                </p>
            )}
            {isHost && !fits && (
                <>
                    <p className="ld-slowno" role="alert">
                        There isn’t enough time left. Each pick would get less than {turnLength(SHORTEST_TURN)}, so the draft can’t start. {!due && 'Pick an earlier time in League settings, or make'}{due && 'Make'} it a live draft, where everyone comes to the site at the same time and takes turns.
                    </p>
                    <div className="ld-actions">
                        <Button variant="secondary" disabled={busy} onClick={() => draft.slowSettings?.({ slow: false })}>
                            Make it a live draft
                        </Button>
                    </div>
                </>
            )}
            {isHost && (sure && fits && enough ? (
                <>
                    <p className="tr-meta">
                        {s.teams.length} teams are in. No one can join the league once you start.
                    </p>
                    <div className="ld-actions">
                        <Button disabled={busy} onClick={draft.start}>
                            Start now
                        </Button>
                        <Button variant="tertiary" onClick={() => setSure(false)}>
                            Wait
                        </Button>
                    </div>
                </>
            ) : (
                <div className="ld-actions">
                    {canSetTime && <Button onClick={onSetTime}>Set a {draft.canceled ? 'new ' : ''}time</Button>}
                    {waiting && <ShareDraftLink league={league} full={false} primary />}
                    {fits && enough && (
                        <Button variant="secondary" disabled={busy} onClick={() => setSure(true)}>
                            {waiting ? `Start with ${s.teams.length} teams` : due ? 'Start draft' : 'Start early'}
                        </Button>
                    )}
                    {!waiting && <ShareDraftLink league={league} full={s.teams.length >= (league.maxTeams ?? 50)} primary={!enough} />}
                    {alone && fits && (
                        <Button variant="secondary" disabled={busy} onClick={() => draft.slowSettings?.({ slow: false })}>
                            Make it a live draft
                        </Button>
                    )}
                </div>
            ))}
            {children}
        </section>
    );
}

/** Shown once per person, and again from "How it works". */
export function SlowDraftGuide({ aliases, wheel, mixed, readyOnly, themesBy, title, startAt, seconds, own, onMakeList, onClose }: { title: string; /** Players draft aliases. */ aliases: boolean; startAt: Date | null; seconds: number; /** The host chose it, so it stays the same. */ own: boolean; wheel?: Wheel | null; mixed?: boolean; readyOnly?: boolean; /** Who decides the themes. Null without them. */ themesBy: ThemesBy | null; onMakeList: () => void; onClose: () => void }) {
    return (
        <Dialog
            open
            title={title}
            onClose={onClose}
            actions={
                <GuideActions wheel={wheel} onMakeList={onMakeList} onClose={onClose} />
            }
        >
            <ol className="dw-guide">
                {themesBy && <ThemeStep by={themesBy} />}
                {wheel && <WheelStep wheel={wheel} mixed={mixed} readyOnly={readyOnly} />}
                {wheel !== 'gymnast' && <li>
                    <DraftIcon name="bookmark" size={24} />
                    <div>
                        <strong>Make your draft list</strong>
                        <p>Rank the {aliases ? 'aliases' : 'gymnasts'} you want, with your favorites first. If you miss your turn, {wheel || themesBy === 'own' ? 'the site spins for you and picks from it' : 'the site picks from it'}.{aliases && ' You’ll find out which gymnast each one is when the draft ends.'}</p>
                    </div>
                </li>}
                <li>
                    <ChatIcon size={24} />
                    <div>
                        <strong>Watch for the bot on Discord</strong>
                        <p>{startAt && `The draft starts ${formatLock(startAt)}. `}The bot tags you in your league’s channel when it’s your turn, with a link to the draft room.</p>
                    </div>
                </li>
                <li>
                    <ClockIcon size={24} />
                    <div>
                        <strong>{wheel || themesBy === 'own' ? 'Spin' : 'Pick'} before your time runs out</strong>
                        <p>You get no more than {turnLength(seconds)} for each pick{own ? '' : ' at the start of the draft. The limit can go up later'}{own ? '. The' : ', and the'} clock runs day and night.</p>
                    </div>
                </li>
            </ol>
        </Dialog>
    );
}
