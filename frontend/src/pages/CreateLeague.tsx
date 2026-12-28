import { AnnounceCard, useAnnounceCardClosed } from '../components/AnnounceCard';
import { DiscordPreview } from '../components/DiscordPreview';
import { canAnnounce, openLeagueChannel, useDiscordPosting } from '../lib/discord';
import { previewPost } from '../lib/discordPreview';
import { useNoStrayClose } from '../lib/useNoStrayClose';
import { startTransition, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { launchConfetti } from '../lib/confetti';
import { announceLeaguesChanged, queueSwitcherTour } from '../lib/firstRun';
import {
    Button,
    ChatIcon,
    CheckIcon,
    ClipboardTextIcon,
    ClockIcon,
    CopyIcon,
    DateTimePicker,
    Dropdown,
    Heading,
    LockIcon,
    MagicWandIcon,
    SegmentedToggle,
    SwapIcon,
    Text,
    TextField
} from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { api, DraftOrder, DraftStyle, League, LeagueIcon, LeagueTeamNotSavedError, WaiverPriority } from '../lib/api';
import { StepIndicator } from '../components/StepIndicator';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { autodraftDeadline, formatLock, formatWhen, now } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { copyText } from '../lib/clipboard';
import { hasHostTrades, hasWaivers, noTradesLockText, toggleTrades, TRADE_CHOICE_LABEL, TradeChoice, tradeChoice, waiverDayLabel, waiverStartOptions } from '../lib/trades';
import { useModals } from '../lib/ModalsContext';
import { FORMATS, formatName, LeagueFormat, placeChoices, PlacedBy, SIDE_NAME_MAX, sideLabels, sideNameError } from '../lib/groups';
import { LeagueIconList, LeagueIconRow } from '../components/LeagueIconPicker';
import { ChoiceList } from '../components/ChoiceList';
import '../styles/groups.css';
import '../styles/slow-draft.css';
import { planSlowDraft, SlowDraftTime } from '../components/SlowDraftTime';
import { LIVE_DRAFTS } from '../lib/liveDraft';
import { checkPool, PoolLimit, useDraftPool, teamsFitting } from '../lib/draftPool';
import { HardModeField } from '../components/HardModeField';
import { MoreOptions } from '../components/MoreOptions';
import { DEFAULT_PICK_SECONDS, PickTimeToggle } from '../components/PickTimeToggle';
import { PoolLimitField } from '../components/PoolLimitField';
import { limitName, nameCount } from '../lib/names';
import { USUAL_TEAMS } from '../lib/calendar';

const STEP_TITLES = ['Name your league', 'Pick a format', 'How do teams score?', 'How are you drafting?', 'How do rosters change after the draft?'];

export const PRESETS: { label: string; rosterSize: number; upCount: number; countScore: number }[] = [
    { label: 'Standard', rosterSize: 20, upCount: 10, countScore: 5 },
    { label: 'Calm', rosterSize: 20, upCount: 12, countScore: 5 },
    { label: 'Florida', rosterSize: 20, upCount: 15, countScore: 5 }
];

/** Friday to Sunday are left out: most meets are then, and Friday is when lineups lock. The database still accepts them. */
export const WAIVER_DAY_OPTIONS: { value: string; label: string }[] = [
    { value: 'mon_2359', label: 'Monday 11:59 PM' },
    { value: 'tue_2359', label: 'Tuesday 11:59 PM' },
    { value: 'wed_2359', label: 'Wednesday 11:59 PM' },
    { value: 'thu_2359', label: 'Thursday 11:59 PM' }
];

export const DRAFT_ORDER_OPTIONS: { value: DraftOrder; label: string }[] = [
    { value: 'snake', label: 'Snake (1, 2, 3, 3, 2, 1)' },
    { value: 'rotating', label: 'Rotating (1, 2, 3, 2, 3, 1)' },
    { value: 'fixed', label: 'Fixed (1, 2, 3, 1, 2, 3)' }
];

/** Round one always starts with the team lowest in the standings; these say what happens after that. */
export const WAIVER_PRIORITY_OPTIONS: { value: WaiverPriority; label: string }[] = [
    { value: 'reverse_snake', label: 'Snake: flips every round' },
    { value: 'reverse_rotating', label: 'Rotating: first team moves to the back' },
    { value: 'reverse_fixed', label: 'Fixed: same every round' }
];

/** 20 minutes from now for a live draft, a day for a slow draft, 4 days for an autodraft, to the next 5 minutes and never past the deadline. */
function defaultDraftStart(style: DraftStyle, slow: boolean): Date {
    const d = now();
    if (slow) d.setDate(d.getDate() + 1);
    else if (style === 'live') d.setMinutes(d.getMinutes() + 20);
    else d.setDate(d.getDate() + 4);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    const latest = autodraftDeadline();
    return d.getTime() > latest.getTime() ? latest : d;
}

function clamp(value: number, min: number, max: number): number {
    if (Number.isNaN(value)) return min;
    return Math.min(max, Math.max(min, Math.round(value)));
}

/** "EST": the viewer's time zone on that date. */
function zoneName(d: Date): string {
    return new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
}

interface NumberStepperProps {
    label: string;
    hint?: string;
    value: number;
    min: number;
    max: number;
    /** 2 when only even numbers work. */
    step?: number;
    onChange: (n: number) => void;
}

/** Minus and plus around a number you can also type. Typing only takes effect when you leave the box, so "15" isn't corrected after the "1". */
export function NumberStepper({ label, hint, value, min, max, step = 1, onChange }: NumberStepperProps) {
    const [typed, setTyped] = useState<string | null>(null);
    const hintId = useId();

    function commit() {
        if (typed !== null && typed.trim() !== '') {
            const n = clamp(Math.ceil(Number(typed) / step) * step, min, max);
            if (n !== value) onChange(n);
        }
        setTyped(null);
    }

    return (
        <div className="cl-stepper">
            <span className="cl-stepper__label">
                {label}
                {hint && <small id={hintId}>{hint}</small>}
            </span>
            <button type="button" aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(value - step)}>
                −
            </button>
            <input
                type="text"
                inputMode="numeric"
                className="cl-stepper__input"
                aria-label={label}
                aria-describedby={hint ? hintId : undefined}
                value={typed ?? value}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 2))}
                onBlur={commit}
                onKeyDown={(e) => e.key === 'Enter' && commit()}
            />
            <button type="button" aria-label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(value + step)}>
                +
            </button>
        </div>
    );
}

interface ChoiceCardProps {
    /** One of several that can be picked together: shows a tick box. */
    multi?: boolean;
    selected: boolean;
    icon: React.ReactNode;
    title: string;
    desc: string;
    disabled?: boolean;
    onClick: () => void;
}

function ChoiceCard({ selected, multi, icon, title, desc, disabled, onClick }: ChoiceCardProps) {
    return (
        <button type="button" className={`choice-card${selected ? ' choice-card--selected' : ''}`} role={multi ? 'checkbox' : undefined} aria-checked={multi ? selected : undefined} aria-pressed={multi ? undefined : selected} disabled={disabled} onClick={onClick}>
            {(selected || multi) && (
                <span className={`choice-card__badge${multi ? ' choice-card__badge--box' : ''}${selected ? '' : ' choice-card__badge--empty'}`}>
                    {selected && <CheckIcon size={12} />}
                </span>
            )}
            <span className="choice-card__icon">{icon}</span>
            <span className="choice-card__title">{title}</span>
            <span className="choice-card__desc">{desc}</span>
        </button>
    );
}

export function CreateLeague() {
    const { createLeagueOpen, createLeagueName, closeCreateLeague, openRoster } = useModals();
    const { user } = useAuth();
    const season = useSeason();
    const navigate = useNavigate();

    const [step, setStep] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const [created, setCreated] = useState(false);
    // The league saved but the host's team didn't: the next try only adds the team.
    const [savedLeague, setSavedLeague] = useState<League | null>(null);
    const [createdLeague, setCreatedLeague] = useState<Awaited<ReturnType<typeof api.createLeague>>['league'] | null>(null);
    const [createdMembership, setCreatedMembership] = useState<Awaited<ReturnType<typeof api.createLeague>>['membership'] | null>(null);
    const [linkCopied, setLinkCopied] = useState(false);
    const [codeCopied, setCodeCopied] = useState(false);

    const [leagueName, setLeagueName] = useState('');
    // From the host page, where people try out a name first.
    useEffect(() => {
        if (createLeagueOpen && createLeagueName) setLeagueName(limitName(createLeagueName, ''));
    }, [createLeagueOpen, createLeagueName]);
    const [themeText, setThemeText] = useState('');
    const [hostPlaying, setHostPlaying] = useState(true);
    const [teamName, setTeamName] = useState('');
    const [teamColors, setTeamColors] = useState<string[]>([]);
    const [leagueIcon, setLeagueIcon] = useState<LeagueIcon>('star');
    const [format, setFormat] = useState<LeagueFormat>('solo');
    const [sideNames, setSideNames] = useState(['', '']);
    const [perSide, setPerSide] = useState(6);
    const [teamTotal, setTeamTotal] = useState(USUAL_TEAMS);
    const [placedBy, setPlacedBy] = useState<PlacedBy>('players');
    const [mySide, setMySide] = useState(1);
    const sides = sideLabels(sideNames);
    const sideError = format === 'versus' ? sideNameError(sideNames) : null;
    const [iconPickerOpen, setIconPickerOpen] = useState(false);

    useNoStrayClose(createLeagueOpen && !created, { escapeCloses: true });

    const [rosterSize, setRosterSize] = useState(20);
    const [upCount, setUpCount] = useState(10);
    const [countScore, setCountScore] = useState(5);
    const activePresetLabel = PRESETS.find((p) => p.rosterSize === rosterSize && p.upCount === upCount && p.countScore === countScore)?.label;

    const discordOn = useDiscordPosting();
    const [cardClosed, closeCard] = useAnnounceCardClosed(createdLeague?.id);
    // Null until the host picks one. Live draft is the default while there's still time for a draft on the site.
    const [pickedDraftStyle, setDraftStyle] = useState<DraftStyle | null>(null);
    const autodraftClosed = season.now.getTime() >= autodraftDeadline().getTime();
    const draftStyle: DraftStyle = pickedDraftStyle ?? (LIVE_DRAFTS && !autodraftClosed ? 'live' : 'previously_drafted');
    const [slowPicked, setSlowPicked] = useState(false);
    const slow = slowPicked && draftStyle === 'live';
    const [draftOrder, setDraftOrder] = useState<DraftOrder>('snake');
    const [firstPick, setFirstPick] = useState<'joined' | 'random'>('random');
    // Null until the host picks a time, so the default follows the draft type and the clock.
    const [pickedDraftStart, setPickedDraftStart] = useState<Date | null>(null);
    const autodraftStart = pickedDraftStart ?? defaultDraftStart(draftStyle, slow);

    const [pickSeconds, setPickSeconds] = useState(DEFAULT_PICK_SECONDS);
    const [pickSecondsSaved, setPickSecondsSaved] = useState(true);

    // Off (null) until the host limits who can be drafted.
    const [poolLimit, setPoolLimit] = useState<PoolLimit>(null);
    const [hardMode, setHardMode] = useState(false);
    const [limiting, setLimiting] = useState(false);
    const everyone = useDraftPool(null, limiting || poolLimit !== null);
    const [pasting, setPasting] = useState(false);
    const poolCheck = checkPool(poolLimit, everyone, { rosterSize, countScore, teams: format === 'versus' ? perSide * 2 : 0 });

    // A small draft pool has room for fewer teams. The draft step says how many.
    const fits = poolLimit && everyone && poolCheck.ok ? teamsFitting(poolLimit, everyone, rosterSize) : 50;
    const mostTeams = format === 'duel' ? fits - (fits % 2) : fits;
    const teams = format === 'versus' ? perSide * 2 : Math.min(teamTotal, mostTeams);

    const [tradeMode, setTradeMode] = useState<TradeChoice>('waiver');
    const [waiverStart, setWaiverStart] = useState('2');
    const [manualInjuryTrades, setManualInjuryTrades] = useState(false);
    const [seasonEndingOnly, setSeasonEndingOnly] = useState(false);
    const [waiverProcessDay, setWaiverProcessDay] = useState('wed_2359');
    const [waiverPriority, setWaiverPriority] = useState<WaiverPriority>('reverse_snake');

    function applyPreset(p: (typeof PRESETS)[number]) {
        setRosterSize(p.rosterSize);
        setUpCount(p.upCount);
        setCountScore(p.countScore);
    }

    function onRosterSizeChange(v: number) {
        setRosterSize(v);
        setUpCount((u) => Math.min(u, v));
        setCountScore((c) => Math.min(c, Math.min(upCount, v)));
    }
    function onUpCountChange(v: number) {
        setUpCount(v);
        setCountScore((c) => Math.min(c, v));
    }
    function onCountScoreChange(v: number) {
        setCountScore(v);
    }

    const draftsOnSite = draftStyle !== 'previously_drafted';
    const autodraftTooLate = draftsOnSite && autodraftStart.getTime() > autodraftDeadline().getTime();
    const autodraftInPast = draftsOnSite && autodraftStart.getTime() <= season.now.getTime();
    const badDraftTime = autodraftTooLate || autodraftInPast;
    const slowPlan = { start: autodraftStart, teams, rosterSize };
    const slowFits = !slow || planSlowDraft(slowPlan).fits;
    const step0Valid =
        leagueName.trim().length > 0 &&
        (!hostPlaying || (teamName.trim().length > 0 && teamColors.length === 2));
    const picksOwnSide = format === 'versus' && placedBy === 'players' && hostPlaying;
    const isWaiver = hasWaivers(tradeMode);
    // Until the week before it locks, a start week still works. A league made mid-season starts with the week that's open.
    const firstStart = Math.max(2, season.week);
    const waiverStartWeek = Math.max(firstStart, Number(waiverStart));
    const pickOrderNow =
        DRAFT_ORDER_OPTIONS.find((o) => o.value === draftOrder)!.label.split(' (')[0] +
        (firstPick === 'random' ? ', teams in random order' : ', first to join goes first');
    const waiverOrderNow = WAIVER_PRIORITY_OPTIONS.find((o) => o.value === waiverPriority)!.label.split(':')[0];
    const injuryNow = !manualInjuryTrades ? 'no injury swaps' : seasonEndingOnly ? 'season-ending swaps' : 'injury swaps';

    // Each step starts at its top, not wherever the last one was scrolled to.
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step, created]);

    function goBack() {
        setFormError(null);
        setStep((s) => Math.max(0, s - 1));
    }
    function goNext() {
        if ((step === 0 && !step0Valid) || (step === 1 && sideError)) return;
        setStep((s) => Math.min(4, s + 1));
    }

    async function handleCreate() {
        setSubmitting(true);
        setFormError(null);
        try {
            const result = await api.createLeague({
                name: leagueName.trim(),
                themeText,
                hostPlaying,
                teamName: teamName.trim(),
                teamColor1: hostPlaying ? (teamColors[0] ?? '') : '',
                teamColor2: hostPlaying ? (teamColors[1] ?? '') : '',
                rosterSize,
                upCount,
                countScore,
                draftStyle,
                draftOrder: draftsOnSite ? draftOrder : null,
                autodraftStartAt: draftsOnSite ? autodraftStart : null,
                pickSeconds: slow || pickSeconds === DEFAULT_PICK_SECONDS ? null : pickSeconds,
                randomDraftOrder: draftsOnSite && firstPick === 'random',
                tradeMode: tradeMode === 'both' ? 'waiver' : tradeMode,
                manualInjuryTrades: tradeMode === 'both' || manualInjuryTrades,
                seasonEndingOnly: tradeMode !== 'both' && seasonEndingOnly,
                anyReasonSwaps: tradeMode === 'both',
                waiverStartWeek,
                waiverProcessDay: isWaiver ? waiverProcessDay : null,
                waiverPriority: isWaiver ? waiverPriority : null,
                leagueIcon,
                poolLimit,
                hardMode,
                format,
                sideNames: format === 'versus' ? sides : null,
                placedBy,
                maxTeams: teams,
                slowDraft: slow,
                side: picksOwnSide ? mySide : null,
                savedLeague
            });
            setCreatedLeague(result.league);
            // The bot tags people there. If this fails, the draft page lets the host try again.
            if (slow) openLeagueChannel(result.league.id).catch(() => {});
            setCreatedMembership(result.membership);
            setPickSecondsSaved(result.pickSecondsSaved);
            setCreated(true);
            // Land on the new league underneath the success screen, so closing
            // it (or finishing the roster) shows the league, and the header
            // switchers, ready for the first-run tour.
            announceLeaguesChanged(result.membership);
            if (user) queueSwitcherTour(user.id);
            if (result.membership) navigate(`/leagues/${result.membership.id}`);
            launchConfetti();
        } catch (e) {
            if (e instanceof LeagueTeamNotSavedError) {
                setSavedLeague(e.league);
                setFormError(
                    hostPlaying ? "Your league was saved, but your team wasn't. Try again to add it." : "Your league was saved, but we couldn't finish setting it up. Try again."
                );
            } else {
                setFormError("Couldn't create your league. Try again.");
            }
        } finally {
            setSubmitting(false);
        }
    }

    async function copyInviteLink() {
        if (!createdLeague) return;
        const url = `${window.location.origin}${import.meta.env.BASE_URL}#/join/${createdLeague.joinCode}`;
        if (!(await copyText(url))) return;
        setLinkCopied(true);
        setTimeout(() => setLinkCopied(false), 2000);
    }
    async function copyInviteCode() {
        if (!createdLeague?.joinCode) return;
        if (!(await copyText(createdLeague.joinCode))) return;
        setCodeCopied(true);
        setTimeout(() => setCodeCopied(false), 2000);
    }

    // The pop-up stays mounted, so closing it (the X or Escape) keeps what was
    // entered for the next time it opens.
    function handleDismiss() {
        if (savedLeague) {
            announceLeaguesChanged();
            handleClose();
        } else {
            closeCreateLeague();
        }
    }

    // Cancel, or finishing, starts the next league from blank.
    function handleClose() {
        closeCreateLeague();
        setStep(0);
        setSubmitting(false);
        setFormError(null);
        setCreated(false);
        setSavedLeague(null);
        setCreatedLeague(null);
        setCreatedMembership(null);
        setLinkCopied(false);
        setCodeCopied(false);
        setLeagueName('');
        setThemeText('');
        setHostPlaying(true);
        setTeamName('');
        setTeamColors([]);
        setLeagueIcon('star');
        setFormat('solo');
        setSideNames(['', '']);
        setPerSide(6);
        setTeamTotal(USUAL_TEAMS);
        setPlacedBy('players');
        setMySide(1);
        setIconPickerOpen(false);
        setRosterSize(20);
        setUpCount(10);
        setCountScore(5);
        setDraftStyle(null);
        setDraftOrder('snake');
        setSlowPicked(false);
        setFirstPick('random');
        setPickedDraftStart(null);
        setPickSeconds(DEFAULT_PICK_SECONDS);
        setPickSecondsSaved(true);
        setPoolLimit(null);
        setHardMode(false);
        setTradeMode('waiver');
        setManualInjuryTrades(false);
        setSeasonEndingOnly(false);
        setWaiverProcessDay('wed_2359');
        setWaiverStart('2');
        setWaiverPriority('reverse_snake');
    }

    // Entries are kept while the pop-up is closed, but not for the next person to log in here.
    const enteredBy = useRef(user?.id);
    useEffect(() => {
        if (enteredBy.current && enteredBy.current !== user?.id) handleClose();
        enteredBy.current = user?.id;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id]);

    // The league page is already open underneath, so a host who drafts on the site only
    // has to close this to reach their draft list.
    const addsRoster = createdLeague?.draftStyle === 'previously_drafted' && season.phase === 'preseason';
    function handleNextStep() {
        if (!createdMembership) return;
        const id = createdMembership.id;
        handleClose();
        if (addsRoster) openRoster(id);
    }

    function handleAnnounce() {
        if (!createdMembership) return;
        // Together, so the Draft tab underneath never shows on the way there, with its guide.
        navigate(`/leagues/${createdMembership.id}/info?settings=announce`);
        startTransition(handleClose);
    }

    if (!createLeagueOpen) return null;

    if (created && createdLeague) {
        // Leagues that draft on the site usually need players, so posting comes first. One that drafts elsewhere often has them already.
        const mayAnnounce = Boolean(createdMembership) && discordOn && canAnnounce(createdLeague, season.now);
        const announceFirst = mayAnnounce && createdLeague.draftStyle !== 'previously_drafted';
        const announceCard = mayAnnounce && (
            <AnnounceCard title={announceFirst ? 'Next, find your players' : 'Need more players?'} onOpen={handleAnnounce} onDismiss={announceFirst ? undefined : closeCard} quiet={!announceFirst}>
                {announceFirst && (
                    <DiscordPreview
                        short
                        post={previewPost(createdLeague, createdMembership?.isPlaying ? 1 : 0, user?.displayName ?? '', { pitch: '', timeCommitment: 'Normal', beginners: false, maxTeams: createdLeague.maxTeams ?? 8, draftAt: null })}
                    />
                )}
            </AnnounceCard>
        );
        return (
            <Dialog open size="lg" ariaLabel="League created" onClose={handleClose}>
                <div className="wizard-panel create-success">
                    <span className="create-success__check">
                        <CheckIcon size={28} />
                    </span>
                    <Heading level={2}>{createdLeague.name} is ready</Heading>
                    {!pickSecondsSaved && (
                        <p className="cl-deadline cl-deadline--error" role="alert">
                            {"The time for each pick didn't save. It's set to 1\u00a0minute, and you can change it on the Draft\u00a0tab."}
                        </p>
                    )}
                    {announceFirst ? (
                        announceCard
                    ) : (
                        <Text tone="secondary">Send this link to your players. They'll log in with Discord{placedBy !== 'players' || format === 'solo' ? ' and set up a team.' : format === 'versus' ? ', set up a team and pick a side.' : ', set up a team and find a partner.'}</Text>
                    )}

                    <Button variant={announceFirst ? 'secondary' : 'primary'} onClick={copyInviteLink} style={{ width: '100%' }}>
                        {linkCopied ? 'Link copied' : 'Copy invite link'}
                    </Button>
                    <button type="button" className="copy-btn cl-code" onClick={copyInviteCode}>
                        {codeCopied ? 'Code copied' : 'Or share the code'} <strong>{createdLeague.joinCode}</strong>
                        {codeCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                    </button>

                    {!announceFirst && !cardClosed && announceCard}

                        <dl className="summary-card">
                            {createdMembership?.isPlaying ? (
                                <div className="summary-card__row">
                                    <dt>Your team</dt>
                                    <dd>{createdMembership.teamName}</dd>
                                </div>
                            ) : (
                                <div className="summary-card__row">
                                    <dt>Host</dt>
                                    <dd>Not playing</dd>
                                </div>
                            )}
                            <div className="summary-card__row">
                                <dt>Format</dt>
                                <dd>{format === 'versus' ? `Versus: ${sides[0]} against ${sides[1]}` : format === 'duel' ? 'Duel: teams of two' : formatName(format)}</dd>
                            </div>
                            {createdLeague.maxTeams && (
                                <div className="summary-card__row">
                                    <dt>Teams</dt>
                                    <dd>Up to {createdLeague.maxTeams}</dd>
                                </div>
                            )}
                            <div className="summary-card__row">
                                <dt>Draft</dt>
                                <dd>
                                    {createdLeague.draftStyle === 'previously_drafted' || !createdLeague.autodraftStartAt
                                        ? 'We draft ourselves'
                                        : `${createdLeague.slowDraft ? 'Slow draft, starts' : createdLeague.draftStyle === 'live' ? 'Live draft,' : 'Autodraft,'} ${formatWhen(createdLeague.autodraftStartAt)}`}
                                </dd>
                            </div>
                            <div className="summary-card__row">
                                <dt>Scoring</dt>
                                <dd>
                                    {createdLeague.rosterSize} gymnasts, {createdLeague.upCount} up, {createdLeague.countScore} count
                                </dd>
                            </div>
                            <div className="summary-card__row">
                                <dt>Trades</dt>
                                <dd>{TRADE_CHOICE_LABEL[tradeChoice(createdLeague)]}</dd>
                            </div>
                        </dl>

                        <div className="wizard-footer wizard-footer--stacked">
                            {createdMembership?.isPlaying && (
                                <Button variant="secondary" onClick={handleNextStep} style={{ width: '100%' }}>
                                    {createdLeague.draftStyle !== 'previously_drafted' ? 'Go to my draft list' : addsRoster ? 'Add my gymnasts' : 'Go to my league'}
                                </Button>
                            )}
                            {(addsRoster || !createdMembership?.isPlaying) && (
                                <Button variant={createdMembership?.isPlaying ? 'tertiary' : 'secondary'} onClick={handleClose} style={{ width: '100%' }}>
                                    {createdMembership?.isPlaying ? 'Do this later' : 'Go to my league'}
                                </Button>
                            )}
                        </div>
                </div>
            </Dialog>
        );
    }

    if (iconPickerOpen) {
        const backToName = () => setIconPickerOpen(false);
        return (
            <Dialog open size="lg" ariaLabel="Choose a league icon" onClose={backToName}>
                <div className="create-league">
                    <Heading level={1}>Choose a league icon</Heading>
                    <LeagueIconList
                        value={leagueIcon}
                        colors={hostPlaying ? teamColors : []}
                        onChange={(icon) => {
                            setLeagueIcon(icon);
                            backToName();
                        }}
                    />
                    <div className="wizard-footer cl-foot">
                        <Button variant="tertiary" onClick={backToName}>
                            ← Back
                        </Button>
                    </div>
                </div>
            </Dialog>
        );
    }

    return (
        <Dialog open size="lg" ariaLabel="Create a league" onClose={submitting ? () => {} : handleDismiss}>
            <div className="create-league">
                <div className="cl-top">
                    <StepIndicator label="Create a league" step={step + 1} count={STEP_TITLES.length} />
                </div>
                <Heading level={1}>{STEP_TITLES[step]}</Heading>

                <div className={step === 0 ? 'wizard-panel cl-name' : 'wizard-panel'}>
                        {step === 0 && (
                            <>
                                <TextField
                                    label="League name"
                                    value={leagueName}
                                    onChange={(v) => setLeagueName(limitName(v, leagueName))}
                                    helperText={nameCount(leagueName, true)}
                                    placeholder="e.g. Gymopoly"
                                    disabled={submitting}
                                />
                                <LeagueIconRow
                                    value={leagueIcon}
                                    onChange={setLeagueIcon}
                                    onShowAll={() => setIconPickerOpen(true)}
                                    colors={hostPlaying ? teamColors : []}
                                    disabled={submitting}
                                />
                                <TextField
                                    label="Theme (optional)"
                                    value={themeText}
                                    onChange={setThemeText}
                                    placeholder="e.g. Academic Baddies Only"
                                    disabled={submitting}
                                />
                                <label className="ls-check">
                                    <input type="checkbox" checked={hostPlaying} disabled={submitting} onChange={(e) => setHostPlaying(e.target.checked)} />
                                    I’m playing in this league too
                                </label>
                                {hostPlaying && (
                                    <div className="cl-team">
                                        <h2>Your team</h2>
                                        <TeamIdentityStep
                                            hideHeading
                                            compact
                                            teamName={teamName}
                                            onTeamNameChange={setTeamName}
                                            colors={teamColors}
                                            onColorsChange={setTeamColors}
                                            leagueIcon={leagueIcon}
                                            disabled={submitting}
                                        />
                                    </div>
                                )}
                            </>
                        )}

                        {step === 1 && (
                            <>
                                <div className="gr-formats" role="radiogroup" aria-label="League format">
                                    {FORMATS.map((f) => (
                                        <button key={f.value} type="button" role="radio" aria-checked={format === f.value} className="gr-format" onClick={() => {
                                                setFormat(f.value);
                                                // Partners need an even number of teams.
                                                if (f.value === 'duel') setTeamTotal((n) => n + (n % 2));
                                            }}>
                                            <strong>{f.name}</strong>
                                            <span>{f.text}</span>
                                        </button>
                                    ))}
                                </div>
                                {format !== 'versus' && (
                                    <NumberStepper label="Teams in the league" hint={format === 'duel' ? 'Even numbers only' : 'Change it anytime'} value={teams} min={2} max={mostTeams} step={format === 'duel' ? 2 : 1} onChange={setTeamTotal} />
                                )}
                                {format === 'versus' && (
                                    <>
                                        <div className="gr-names">
                                            <TextField label="First side" value={sideNames[0]} placeholder="Side 1" onChange={(v: string) => setSideNames([v.slice(0, SIDE_NAME_MAX), sideNames[1]])} />
                                            <TextField label="Second side" value={sideNames[1]} placeholder="Side 2" onChange={(v: string) => setSideNames([sideNames[0], v.slice(0, SIDE_NAME_MAX)])} />
                                        </div>
                                        {sideError && (
                                            <p className="tr-error" role="alert">
                                                {sideError}
                                            </p>
                                        )}
                                        <NumberStepper label="Players on each side" hint={`${perSide * 2} players in the league`} value={perSide} min={2} max={25} onChange={setPerSide} />
                                    </>
                                )}
                                {format !== 'solo' && (
                                    <div className="gs-block">
                                        <Text size="caption" tone="secondary">
                                            {format === 'versus' ? 'How do players get on a side?' : 'How do players get a partner?'}
                                        </Text>
                                        <ChoiceList
                                            label={format === 'versus' ? 'How players get on a side' : 'How players get a partner'}
                                            value={placedBy}
                                            onChange={setPlacedBy}
                                            options={placeChoices(format)}
                                        />
                                        <p>
                                            {format === 'versus'
                                                ? 'You can move anyone to the other side until Week 1 locks.'
                                                : placedBy === 'players'
                                                  ? 'Anyone who doesn’t find a partner gets one at random. The draft waits for an even number of teams.'
                                                  : 'You can change pairs until Week 1 locks. The draft waits for an even number of teams.'}
                                        </p>
                                    </div>
                                )}
                                {picksOwnSide && (
                                    <div className="gs-mine">
                                        Your side
                                        <span className="gr-pick" role="group" aria-label="Your side">
                                            {sides.map((n, i) => (
                                                <button key={i} type="button" aria-pressed={mySide === i + 1} onClick={() => setMySide(i + 1)}>
                                                    {n}
                                                </button>
                                            ))}
                                        </span>
                                    </div>
                                )}
                            </>
                        )}

                        {step === 2 && (
                            <>
                                <div>
                                    <Text size="caption" tone="secondary">
                                        Pick a setup. You can change it later in League settings.
                                    </Text>
                                    <div className="preset-row" style={{ marginTop: 8 }}>
                                        {PRESETS.map((p) => (
                                            <button
                                                key={p.label}
                                                type="button"
                                                aria-pressed={activePresetLabel === p.label}
                                                className={`preset-btn${activePresetLabel === p.label ? ' preset-btn--active' : ''}`}
                                                onClick={() => applyPreset(p)}
                                            >
                                                {p.label}
                                                <span>
                                                    {p.rosterSize} gymnasts per team. Put up {p.upCount} on each event, best {p.countScore} count.
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <MoreOptions
                                    title="Set your own numbers"
                                    current={activePresetLabel ? undefined : `${rosterSize} gymnasts, ${upCount} up, ${countScore} count`}
                                >
                                    <NumberStepper label="Gymnasts per team" value={rosterSize} min={5} max={50} onChange={onRosterSizeChange} />
                                    <NumberStepper label="Up" hint="gymnasts on each event, every week" value={upCount} min={1} max={rosterSize} onChange={onUpCountChange} />
                                    <NumberStepper label="Count" hint="best scores that count on each event" value={countScore} min={1} max={upCount} onChange={onCountScoreChange} />
                                </MoreOptions>
                            </>
                        )}

                        {step === 3 && (
                            <>
                                <div className="panel">
                                    <div className="card-grid cl-choices">
                                        {LIVE_DRAFTS && (
                                            <ChoiceCard
                                                selected={draftStyle === 'live' && !slow}
                                                icon={<ClockIcon size={22} />}
                                                title="Live draft"
                                                desc={autodraftClosed ? `Closed for this season. It had to be by ${formatLock(autodraftDeadline())}.` : 'Everyone comes to the site at the time you set and takes turns picking on a clock.'}
                                                disabled={autodraftClosed}
                                                onClick={() => {
                                                    setDraftStyle('live');
                                                    setSlowPicked(false);
                                                }}
                                            />
                                        )}
                                        {LIVE_DRAFTS && (
                                            <ChoiceCard
                                                selected={slow}
                                                icon={<ChatIcon size={22} />}
                                                title="Slow draft"
                                                desc={autodraftClosed ? `Closed for this season. It had to be by ${formatLock(autodraftDeadline())}.` : 'Players get more time to pick, up to 12 hours. Our bot tags you on Discord when it’s your turn, and if you miss it, the site picks from your draft list.'}
                                                disabled={autodraftClosed}
                                                onClick={() => {
                                                    setDraftStyle('live');
                                                    setSlowPicked(true);
                                                }}
                                            />
                                        )}
                                        <ChoiceCard
                                            selected={draftStyle === 'autodraft'}
                                            icon={<MagicWandIcon size={22} />}
                                            title="Autodraft"
                                            desc={autodraftClosed ? `Closed for this season. It had to run by ${formatLock(autodraftDeadline())}.` : 'Each player ranks the gymnasts they want. At the time you set, the site drafts every team from those lists.'}
                                            disabled={autodraftClosed}
                                            onClick={() => setDraftStyle('autodraft')}
                                        />
                                        <ChoiceCard
                                            selected={draftStyle === 'previously_drafted'}
                                            icon={<ClipboardTextIcon size={22} />}
                                            title="We draft ourselves"
                                            desc="Hold your draft on Discord or anywhere else. Then each player adds the gymnasts they drafted."
                                            onClick={() => setDraftStyle('previously_drafted')}
                                        />
                                    </div>

                                    <Text size="caption" tone="secondary">
                                        You can't change this after you create the league.
                                    </Text>

                                    {draftsOnSite && (
                                        <>
                                            <DateTimePicker label={slow ? `Slow draft starts (your time, ${zoneName(autodraftStart)})` : `${draftStyle === 'live' ? 'Live draft' : 'Autodraft'} time (your time, ${zoneName(autodraftStart)})`} value={autodraftStart} onChange={setPickedDraftStart} />
                                            {(!slow || badDraftTime) && (
                                                <p className={`cl-deadline${badDraftTime ? ' cl-deadline--error' : ''}`} role={badDraftTime ? 'alert' : undefined}>
                                                {autodraftInPast ? 'Pick a time that hasn’t passed. ' : autodraftTooLate ? 'Too late. ' : ''}The draft has to be by {formatLock(autodraftDeadline())}.
                                                </p>
                                            )}
                                            {slow && !badDraftTime && <SlowDraftTime plan={slowPlan} />}
                                            {draftStyle === 'live' && !slow && (
                                                <div className="toggle-block">
                                                    <Text size="caption" tone="secondary">
                                                        Time for each pick
                                                    </Text>
                                                    <PickTimeToggle seconds={pickSeconds} onChange={setPickSeconds} />
                                                    <Text size="caption" tone="secondary">
                                                        You can change it until the draft starts.
                                                    </Text>
                                                </div>
                                            )}
                                            <MoreOptions title="Pick order" current={pickOrderNow}>
                                            <div className="toggle-block">
                                                <div className="priority-list">
                                                    {DRAFT_ORDER_OPTIONS.map((o) => {
                                                        const on = draftOrder === o.value;
                                                        return (
                                                            <button
                                                                type="button"
                                                                key={o.value}
                                                                className="priority-opt"
                                                                aria-pressed={on}
                                                                onClick={() => setDraftOrder(o.value)}
                                                            >
                                                                <span className={`priority-check cl-radio${on ? ' priority-check--on' : ''}`} />
                                                                <Text size="caption">{o.label}</Text>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                                <div className="toggle-block">
                                                    <Text size="caption" tone="secondary">
                                                        Which team goes first?
                                                    </Text>
                                                    <SegmentedToggle
                                                        size="sm"
                                                        value={firstPick}
                                                        onChange={setFirstPick}
                                                        options={[
                                                            { value: 'random', label: 'Random' },
                                                            { value: 'joined', label: 'First to join' }
                                                        ]}
                                                    />
                                                    <Text size="caption" tone="secondary">
                                                        {firstPick === 'random'
                                                            ? `The site draws the team order when ${slow ? 'the draft starts' : draftStyle === 'live' ? 'you start the draft' : 'the draft runs'}. You can change it in League settings.`
                                                            : 'Teams pick in the order they join. You can change it in League settings.'}
                                                    </Text>
                                                </div>
                                            </MoreOptions>
                                        </>
                                    )}
                                    <PoolLimitField onOpen={() => setLimiting(true)} value={poolLimit} onChange={setPoolLimit} everyone={everyone} check={poolCheck} draftsOnSite={draftsOnSite} onPending={setPasting} />
                                    {draftsOnSite && <HardModeField value={hardMode} onChange={setHardMode} />}
                                </div>
                            </>
                        )}

                        {step === 4 && (
                            <>
                                <Text tone="secondary">Teams swap gymnasts with the draft pool, which is everyone not on a team. Pick one, both, or no trades.</Text>

                                <div className="card-grid cl-choices">
                                    <ChoiceCard
                                        multi
                                        selected={isWaiver}
                                        icon={<SwapIcon size={22} />}
                                        title="Waiver wire"
                                        desc="Teams put in claims during the week. Once a week the site hands them out in order."
                                        onClick={() => setTradeMode(toggleTrades(tradeMode, 'waiver'))}
                                    />
                                    <ChoiceCard
                                        multi
                                        selected={hasHostTrades(tradeMode)}
                                        icon={<ChatIcon size={22} />}
                                        title="Host-approved trades"
                                        desc="Teams ask you for a swap, and you approve or decline each one."
                                        onClick={() => setTradeMode(toggleTrades(tradeMode, 'no_trades'))}
                                    />
                                    <ChoiceCard
                                        multi
                                        selected={tradeMode === 'none'}
                                        icon={<LockIcon size={22} />}
                                        title="No trades"
                                        desc={`${noTradesLockText(draftStyle)}. After that, only you can move a gymnast, to fix a mistake.`}
                                        onClick={() => setTradeMode('none')}
                                    />
                                </div>

                                {isWaiver && (
                                    <div className="panel">
                                        <div className="toggle-block">
                                            <Text size="caption" tone="secondary">
                                                Waivers run every
                                            </Text>
                                            <Dropdown
                                                placeholder="Select"
                                                value={waiverProcessDay}
                                                options={WAIVER_DAY_OPTIONS.map((o) => ({ ...o, label: waiverDayLabel(o.value) }))}
                                                onChange={setWaiverProcessDay}
                                            />
                                        </div>
                                        <div className="toggle-block">
                                            <Text size="caption" tone="secondary">
                                                Waivers start in
                                            </Text>
                                            <Dropdown
                                                value={String(waiverStartWeek)}
                                                options={waiverStartOptions(waiverProcessDay, firstStart, season.lastWeek, season.season)}
                                                onChange={setWaiverStart}
                                            />
                                        </div>
                                        <MoreOptions
                                            title={tradeMode === 'both' ? 'Waiver order' : 'Waiver order and injuries'}
                                            current={tradeMode === 'both' ? waiverOrderNow : `${waiverOrderNow}, ${injuryNow}`}
                                        >
                                        <div className="toggle-block">
                                            <Text size="caption" tone="secondary">
                                                Waiver order. The team lowest in the standings always goes first in round one.
                                            </Text>
                                            <div className="priority-list">
                                                {WAIVER_PRIORITY_OPTIONS.map((o) => {
                                                    const on = waiverPriority === o.value;
                                                    return (
                                                        <button
                                                            type="button"
                                                            key={o.value}
                                                            className="priority-opt"
                                                            aria-pressed={on}
                                                            onClick={() => setWaiverPriority(o.value)}
                                                        >
                                                            <span className={`priority-check cl-radio${on ? ' priority-check--on' : ''}`} />
                                                            <Text size="caption">{o.label}</Text>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        {tradeMode === 'waiver' && (
                                            <label className="ls-check">
                                                <input type="checkbox" checked={manualInjuryTrades} onChange={(e) => setManualInjuryTrades(e.target.checked)} />
                                                Let teams ask me for an injury swap outside of waivers
                                            </label>
                                        )}
                                        {tradeMode === 'waiver' && manualInjuryTrades && (
                                            <label className="ls-check cl-under">
                                                <input type="checkbox" checked={seasonEndingOnly} onChange={(e) => setSeasonEndingOnly(e.target.checked)} />
                                                Only for season-ending injuries (ACL, Achilles, surgery)
                                            </label>
                                        )}
                                        </MoreOptions>
                                    </div>
                                )}
                            </>
                        )}

                        <div className="wizard-footer cl-foot">
                            {formError && (
                                <div className="form-error" role="alert">
                                    {formError}
                                </div>
                            )}
                            {step === 0 ? (
                                <Button variant="tertiary" onClick={handleClose} disabled={submitting}>
                                    Cancel
                                </Button>
                            ) : (
                                <Button variant="tertiary" onClick={goBack} disabled={submitting || savedLeague !== null}>
                                    ← Back
                                </Button>
                            )}
                            {step === 4 ? (
                                <Button onClick={handleCreate} disabled={submitting || (badDraftTime && !savedLeague)}>
                                    {submitting ? 'Creating' : savedLeague ? 'Try again' : 'Create league'}
                                </Button>
                            ) : (
                                <Button onClick={goNext} disabled={(step === 0 && !step0Valid) || (step === 1 && Boolean(sideError)) || (step === 3 && (badDraftTime || !slowFits || !poolCheck.ok || pasting))}>
                                    Next →
                                </Button>
                            )}
                        </div>
                </div>
            </div>
        </Dialog>
    );
}
