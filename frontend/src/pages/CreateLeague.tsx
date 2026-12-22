import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { announceLeaguesChanged, queueSwitcherTour } from '../lib/firstRun';
import {
    BooksIcon,
    Button,
    ButterflyIcon,
    CheckIcon,
    ClipboardTextIcon,
    ClockIcon,
    CoinsIcon,
    ConfettiIcon,
    CopyIcon,
    CrownIcon,
    DateTimePicker,
    Dialog,
    DiceThreeIcon,
    Dropdown,
    EvergreenTreeIcon,
    ExamIcon,
    FastForwardIcon,
    FireIcon,
    GiftIcon,
    GlobeIcon,
    GraduationCapIcon,
    HandPeaceIcon,
    Heading,
    LockIcon,
    MagicWandIcon,
    MedalIcon,
    MoonStarsIcon,
    MusicNotesIcon,
    PaletteIcon,
    PawPrintIcon,
    SegmentedToggle,
    ShootingStarIcon,
    SnowflakeIcon,
    SparkleIcon,
    StarIcon,
    StudentIcon,
    SwapIcon,
    Text,
    TextField,
    TrophyIcon,
    UnicornIcon,
    YinYangIcon
} from 'gymcord-design-system';
import { api, DraftOrder, DraftStyle, LeagueIcon, TradeMode, WaiverPriority } from '../lib/api';
import { StepIndicator } from '../components/StepIndicator';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { autodraftDeadline, formatLock, now } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { copyText } from '../lib/clipboard';
import { waiverDayLabel } from '../lib/trades';
import { useModals } from '../lib/ModalsContext';
import { LIVE_DRAFTS } from '../lib/liveDraft';

export const LEAGUE_ICON_OPTIONS: { value: LeagueIcon; label: string; icon: JSX.Element }[] = [
    { value: 'books', label: 'Books', icon: <BooksIcon size={20} /> },
    { value: 'butterfly', label: 'Butterfly', icon: <ButterflyIcon size={20} /> },
    { value: 'coins', label: 'Coins', icon: <CoinsIcon size={20} /> },
    { value: 'confetti', label: 'Confetti', icon: <ConfettiIcon size={20} /> },
    { value: 'crown', label: 'Crown', icon: <CrownIcon size={20} /> },
    { value: 'dice-three', label: 'Dice', icon: <DiceThreeIcon size={20} /> },
    { value: 'evergreen-tree', label: 'Evergreen tree', icon: <EvergreenTreeIcon size={20} /> },
    { value: 'exam', label: 'Exam', icon: <ExamIcon size={20} /> },
    { value: 'fast-forward', label: 'Fast forward', icon: <FastForwardIcon size={20} /> },
    { value: 'fire', label: 'Fire', icon: <FireIcon size={20} /> },
    { value: 'gift', label: 'Gift', icon: <GiftIcon size={20} /> },
    { value: 'globe', label: 'Globe', icon: <GlobeIcon size={20} /> },
    { value: 'graduation-cap', label: 'Graduation cap', icon: <GraduationCapIcon size={20} /> },
    { value: 'hand-peace', label: 'Peace sign', icon: <HandPeaceIcon size={20} /> },
    { value: 'magic-wand', label: 'Magic wand', icon: <MagicWandIcon size={20} /> },
    { value: 'medal', label: 'Medal', icon: <MedalIcon size={20} /> },
    { value: 'moon-stars', label: 'Moon and stars', icon: <MoonStarsIcon size={20} /> },
    { value: 'music-notes', label: 'Music notes', icon: <MusicNotesIcon size={20} /> },
    { value: 'palette', label: 'Palette', icon: <PaletteIcon size={20} /> },
    { value: 'paw-print', label: 'Paw print', icon: <PawPrintIcon size={20} /> },
    { value: 'shooting-star', label: 'Shooting star', icon: <ShootingStarIcon size={20} /> },
    { value: 'snowflake', label: 'Snowflake', icon: <SnowflakeIcon size={20} /> },
    { value: 'sparkle', label: 'Sparkle', icon: <SparkleIcon size={20} /> },
    { value: 'star', label: 'Star', icon: <StarIcon size={20} /> },
    { value: 'student', label: 'Student', icon: <StudentIcon size={20} /> },
    { value: 'trophy', label: 'Trophy', icon: <TrophyIcon size={20} /> },
    { value: 'unicorn', label: 'Unicorn', icon: <UnicornIcon size={20} /> },
    { value: 'yin-yang', label: 'Yin yang', icon: <YinYangIcon size={20} /> }
];

const STEP_LABELS = ['Details', 'Rules', 'Draft', 'Trades'];

export const PRESETS: { label: string; rosterSize: number; upCount: number; countScore: number }[] = [
    { label: 'Standard', rosterSize: 20, upCount: 10, countScore: 5 },
    { label: 'Hardcore', rosterSize: 20, upCount: 5, countScore: 5 },
    { label: 'Florida', rosterSize: 20, upCount: 20, countScore: 5 },
    { label: 'Deep', rosterSize: 30, upCount: 20, countScore: 5 }
];

export const WAIVER_DAY_OPTIONS: { value: string; label: string }[] = [
    { value: 'sun_2359', label: 'Sunday 11:59 PM' },
    { value: 'mon_2359', label: 'Monday 11:59 PM' },
    { value: 'tue_2359', label: 'Tuesday 11:59 PM' },
    { value: 'wed_2359', label: 'Wednesday 11:59 PM' },
    { value: 'thu_2359', label: 'Thursday 11:59 PM' },
    { value: 'fri_2359', label: 'Friday 11:59 PM' },
    { value: 'sat_2359', label: 'Saturday 11:59 PM' }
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

function defaultAutodraftStart(): Date {
    const d = now();
    d.setDate(d.getDate() + 7);
    d.setHours(20, 0, 0, 0);
    const latest = autodraftDeadline();
    return d.getTime() > latest.getTime() ? latest : d;
}

function clamp(value: number, min: number, max: number): number {
    if (Number.isNaN(value)) return min;
    return Math.min(max, Math.max(min, Math.round(value)));
}

async function launchConfetti() {
    const { default: confetti } = await import('canvas-confetti');
    const duration = 400;
    const animationEnd = Date.now() + duration;
    let skew = 1;

    (function frame() {
        const timeLeft = animationEnd - Date.now();
        const ticks = Math.max(200, 500 * (timeLeft / duration));
        skew = Math.max(0.8, skew - 0.001);

        confetti({
            particleCount: 1,
            startVelocity: 0,
            ticks,
            origin: { x: Math.random(), y: Math.random() * skew - 0.2 },
            colors: ['#ffffff'],
            shapes: ['circle'],
            gravity: 0.4 + Math.random() * 0.2,
            scalar: 0.4 + Math.random() * 0.6,
            drift: Math.random() * 0.8 - 0.4
        });

        if (timeLeft > 0) requestAnimationFrame(frame);
    })();
}

interface ChoiceCardProps {
    selected: boolean;
    icon: React.ReactNode;
    title: string;
    desc: string;
    disabled?: boolean;
    onClick: () => void;
}

function ChoiceCard({ selected, icon, title, desc, disabled, onClick }: ChoiceCardProps) {
    return (
        <button type="button" className={`choice-card${selected ? ' choice-card--selected' : ''}`} aria-pressed={selected} disabled={disabled} onClick={onClick}>
            {selected && (
                <span className="choice-card__badge">
                    <CheckIcon size={12} />
                </span>
            )}
            <span className="choice-card__icon">{icon}</span>
            <span className="choice-card__title">{title}</span>
            <span className="choice-card__desc">{desc}</span>
        </button>
    );
}

export function CreateLeague() {
    const { createLeagueOpen, closeCreateLeague, openRoster } = useModals();
    const { user } = useAuth();
    const season = useSeason();
    const navigate = useNavigate();

    const [step, setStep] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const [created, setCreated] = useState(false);
    const [createdLeague, setCreatedLeague] = useState<Awaited<ReturnType<typeof api.createLeague>>['league'] | null>(null);
    const [createdMembership, setCreatedMembership] = useState<Awaited<ReturnType<typeof api.createLeague>>['membership'] | null>(null);
    const [linkCopied, setLinkCopied] = useState(false);
    const [codeCopied, setCodeCopied] = useState(false);

    const [leagueName, setLeagueName] = useState('');
    const [themeText, setThemeText] = useState('');
    const [hostPlaying, setHostPlaying] = useState<'Yes' | 'No'>('Yes');
    const [teamName, setTeamName] = useState('');
    const [teamColors, setTeamColors] = useState<string[]>([]);
    const [leagueIcon, setLeagueIcon] = useState<LeagueIcon>('star');
    const [iconPickerOpen, setIconPickerOpen] = useState(false);
    const iconPickerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!iconPickerOpen) return;
        function onDocClick(e: MouseEvent) {
            if (iconPickerRef.current && !iconPickerRef.current.contains(e.target as Node)) setIconPickerOpen(false);
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') setIconPickerOpen(false);
        }
        document.addEventListener('mousedown', onDocClick);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onDocClick);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [iconPickerOpen]);

    const [rosterSize, setRosterSize] = useState(20);
    const [upCount, setUpCount] = useState(10);
    const [countScore, setCountScore] = useState(5);
    const [activePresetLabel, setActivePresetLabel] = useState<string | null>('Standard');

    const [draftStyle, setDraftStyle] = useState<DraftStyle>('previously_drafted');
    const [draftOrder, setDraftOrder] = useState<DraftOrder>('snake');
    const [firstPick, setFirstPick] = useState<'joined' | 'random'>('joined');
    const [autodraftStart, setAutodraftStart] = useState<Date>(defaultAutodraftStart);

    const [tradeMode, setTradeMode] = useState<TradeMode>('waiver');
    const [manualInjuryTrades, setManualInjuryTrades] = useState<'Yes' | 'No'>('No');
    const [seasonEndingOnly, setSeasonEndingOnly] = useState<'Yes' | 'No'>('No');
    const [waiverProcessDay, setWaiverProcessDay] = useState('wed_2359');
    const [waiverPriority, setWaiverPriority] = useState<WaiverPriority>('reverse_snake');

    function applyPreset(p: (typeof PRESETS)[number]) {
        setRosterSize(p.rosterSize);
        setUpCount(p.upCount);
        setCountScore(p.countScore);
        setActivePresetLabel(p.label);
    }

    function onRosterSizeChange(v: number) {
        setRosterSize(v);
        setUpCount((u) => Math.min(u, v));
        setCountScore((c) => Math.min(c, Math.min(upCount, v)));
        setActivePresetLabel(null);
    }
    function onUpCountChange(v: number) {
        setUpCount(v);
        setCountScore((c) => Math.min(c, v));
        setActivePresetLabel(null);
    }
    function onCountScoreChange(v: number) {
        setCountScore(v);
        setActivePresetLabel(null);
    }

    const draftsOnSite = draftStyle !== 'previously_drafted';
    const autodraftTooLate = draftsOnSite && autodraftStart.getTime() > autodraftDeadline().getTime();
    const autodraftInPast = draftsOnSite && autodraftStart.getTime() <= season.now.getTime();
    const autodraftClosed = season.now.getTime() >= autodraftDeadline().getTime();
    const badDraftTime = autodraftTooLate || autodraftInPast;
    const step0Valid =
        leagueName.trim().length > 0 &&
        (hostPlaying === 'No' || (teamName.trim().length > 0 && teamColors.length === 2));
    const isWaiver = tradeMode === 'waiver';

    // Each step starts at its top, not wherever the last one was scrolled to.
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step, created]);

    function goBack() {
        setStep((s) => Math.max(0, s - 1));
    }
    function goNext() {
        if (step === 0 && !step0Valid) return;
        setStep((s) => Math.min(3, s + 1));
    }

    async function handleCreate() {
        setSubmitting(true);
        setFormError(null);
        try {
            const result = await api.createLeague({
                name: leagueName.trim(),
                themeText,
                hostPlaying: hostPlaying === 'Yes',
                teamName: teamName.trim(),
                teamColor1: hostPlaying === 'Yes' ? (teamColors[0] ?? '') : '',
                teamColor2: hostPlaying === 'Yes' ? (teamColors[1] ?? '') : '',
                rosterSize,
                upCount,
                countScore,
                draftStyle,
                draftOrder: draftsOnSite ? draftOrder : null,
                autodraftStartAt: draftsOnSite ? autodraftStart : null,
                randomDraftOrder: draftStyle === 'autodraft' && firstPick === 'random',
                tradeMode,
                manualInjuryTrades: manualInjuryTrades === 'Yes',
                seasonEndingOnly: seasonEndingOnly === 'Yes',
                waiverProcessDay: isWaiver ? waiverProcessDay : null,
                waiverPriority: isWaiver ? waiverPriority : null,
                leagueIcon
            });
            setCreatedLeague(result.league);
            setCreatedMembership(result.membership);
            setCreated(true);
            // Land on the new league underneath the success screen, so closing
            // it (or finishing the roster) shows the league, and the header
            // switchers, ready for the first-run tour.
            announceLeaguesChanged();
            if (user) queueSwitcherTour(user.id);
            if (result.membership) navigate(`/leagues/${result.membership.id}`);
            launchConfetti();
        } catch {
            setFormError("Couldn't create your league. Try again.");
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
        if (!createdLeague) return;
        if (!(await copyText(createdLeague.joinCode))) return;
        setCodeCopied(true);
        setTimeout(() => setCodeCopied(false), 2000);
    }

    // This is a persistently-mounted modal now, not a page that unmounts on
    // navigation — reset back to a blank step 0 on close (however it closes:
    // the X, backdrop, Escape, Cancel, or after finishing) so the next open
    // always starts fresh instead of showing whatever was left over.
    function handleClose() {
        closeCreateLeague();
        setStep(0);
        setSubmitting(false);
        setFormError(null);
        setCreated(false);
        setCreatedLeague(null);
        setCreatedMembership(null);
        setLinkCopied(false);
        setCodeCopied(false);
        setLeagueName('');
        setThemeText('');
        setHostPlaying('Yes');
        setTeamName('');
        setLeagueIcon('star');
        setIconPickerOpen(false);
        setRosterSize(20);
        setUpCount(10);
        setCountScore(5);
        setActivePresetLabel('Standard');
        setDraftStyle('previously_drafted');
        setDraftOrder('snake');
        setFirstPick('joined');
        setAutodraftStart(defaultAutodraftStart());
        setTradeMode('waiver');
        setManualInjuryTrades('No');
        setSeasonEndingOnly('No');
        setWaiverProcessDay('wed_2359');
        setWaiverPriority('reverse_snake');
    }

    // The league page is already open underneath, so a host who drafts on the site only
    // has to close this to reach their draft list.
    const addsRoster = createdLeague?.draftStyle === 'previously_drafted' && season.phase === 'preseason';
    function handleNextStep() {
        if (!createdMembership) return;
        const id = createdMembership.id;
        handleClose();
        if (addsRoster) openRoster(id);
    }

    if (!createLeagueOpen) return null;

    if (created && createdLeague) {
        return (
            <Dialog open size="lg" ariaLabel="League created" onClose={handleClose}>
                <div className="wizard-panel create-success">
                    <span className="create-success__check">
                        <CheckIcon size={28} />
                    </span>
                    <Heading level={2}>{createdLeague.name} is ready</Heading>
                    <Text tone="secondary">Send this link to your players. They'll log in with Discord and set up a team.</Text>

                        <div className="invite-code-box">
                            <span className="invite-code-box__value invite-code-box__value--link">
                                {`${window.location.origin}${import.meta.env.BASE_URL}#/join/${createdLeague.joinCode}`}
                            </span>
                            <button type="button" className="copy-btn" onClick={copyInviteLink} aria-label="Copy invite link">
                                {linkCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />} {linkCopied ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                        <div className="invite-code-box">
                            <span className="invite-code-box__value">
                                <span className="invite-code-box__label">Code</span> {createdLeague.joinCode}
                            </span>
                            <button type="button" className="copy-btn" onClick={copyInviteCode} aria-label="Copy invite code">
                                {codeCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />} {codeCopied ? 'Copied' : 'Copy'}
                            </button>
                        </div>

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
                                <dd>
                                    {createdLeague.rosterSize} gymnasts, {createdLeague.upCount} up, {createdLeague.countScore} count
                                </dd>
                            </div>
                            <div className="summary-card__row">
                                <dt>Trades</dt>
                                <dd>{createdLeague.tradeMode === 'waiver' ? 'Waiver wire' : 'Host-approved trades'}</dd>
                            </div>
                        </dl>

                        <div className="wizard-footer wizard-footer--stacked">
                            {createdMembership?.isPlaying && (
                                <Button onClick={handleNextStep} style={{ width: '100%' }}>
                                    {createdLeague.draftStyle !== 'previously_drafted' ? 'Go to my draft list' : addsRoster ? 'Add my gymnasts' : 'Go to my league'}
                                </Button>
                            )}
                            {(addsRoster || !createdMembership?.isPlaying) && (
                                <Button variant="secondary" onClick={handleClose} style={{ width: '100%' }}>
                                    {createdMembership?.isPlaying ? 'Do this later' : 'Go to my league'}
                                </Button>
                            )}
                        </div>
                </div>
            </Dialog>
        );
    }

    return (
        <Dialog open size="lg" ariaLabel="Create a league" onClose={handleClose}>
            <Heading level={1}>Create a league</Heading>
            {step === 0 && <Text tone="secondary">Set it up in four short steps, then invite your players. You can change most settings later.</Text>}
            <div style={{ marginTop: 24 }}>
                <StepIndicator steps={STEP_LABELS} currentIndex={step} />
            </div>

            <div className="wizard-panel">
                {formError && (
                        <div className="form-error" role="alert">
                            {formError}
                        </div>
                    )}

                    {step === 0 && (
                        <>
                            <div className="league-name-row">
                                <div className="league-name-row__field">
                                    <TextField
                                        label="League name"
                                        value={leagueName}
                                        onChange={setLeagueName}
                                        placeholder="e.g. Gymopoly"
                                        disabled={submitting}
                                    />
                                </div>
                                <div className="league-icon-picker" ref={iconPickerRef}>
                                    <button
                                        type="button"
                                        className="league-icon-picker__trigger"
                                        onClick={() => setIconPickerOpen((o) => !o)}
                                        aria-expanded={iconPickerOpen}
                                        aria-label="Choose league icon"
                                        disabled={submitting}
                                    >
                                        {LEAGUE_ICON_OPTIONS.find((o) => o.value === leagueIcon)?.icon}
                                    </button>
                                    {iconPickerOpen && (
                                        <div className="league-icon-picker__menu">
                                            {LEAGUE_ICON_OPTIONS.map((o) => (
                                                <button
                                                    type="button"
                                                    key={o.value}
                                                    className={`league-icon-picker__option${o.value === leagueIcon ? ' league-icon-picker__option--selected' : ''}`}
                                                    onClick={() => {
                                                        setLeagueIcon(o.value);
                                                        setIconPickerOpen(false);
                                                    }}
                                                    aria-label={o.label}
                                                    title={o.label}
                                                >
                                                    {o.icon}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <TextField
                                label="Theme (optional)"
                                value={themeText}
                                onChange={setThemeText}
                                placeholder="e.g. Academic Baddies Only"
                                disabled={submitting}
                            />
                            <div className="toggle-block">
                                <Text size="caption" tone="secondary">
                                    Are you playing in this league too?
                                </Text>
                                <SegmentedToggle
                                    size="sm"
                                    value={hostPlaying}
                                    onChange={setHostPlaying}
                                    options={[
                                        { value: 'No', label: 'No' },
                                        { value: 'Yes', label: 'Yes' }
                                    ]}
                                />
                            </div>
                            {hostPlaying === 'Yes' && (
                                <TeamIdentityStep
                                    hideHeading
                                    teamName={teamName}
                                    onTeamNameChange={setTeamName}
                                    colors={teamColors}
                                    onColorsChange={setTeamColors}
                                    leagueName={leagueName.trim() || 'your league'}
                                    leagueIcon={leagueIcon}
                                    disabled={submitting}
                                />
                            )}
                        </>
                    )}

                    {step === 1 && (
                        <>
                            <Heading level={2}>League rules</Heading>
                            <div>
                                <Text size="caption" tone="secondary">
                                    Start from a common setup, or set your own below
                                </Text>
                                <div className="preset-row" style={{ marginTop: 8 }}>
                                    {PRESETS.map((p) => (
                                        <button
                                            key={p.label}
                                            type="button"
                                            className={`preset-btn${activePresetLabel === p.label ? ' preset-btn--active' : ''}`}
                                            onClick={() => applyPreset(p)}
                                        >
                                            {p.label}
                                            <span>
                                                {p.rosterSize} gymnasts, {p.upCount} up, {p.countScore} count
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="slider-block">
                                <div className="slider-row">
                                    <Text size="caption" tone="secondary">
                                        Gymnasts per team
                                    </Text>
                                    <input
                                        type="number"
                                        className="slider-block__val-input"
                                        min={5}
                                        max={50}
                                        value={rosterSize}
                                        onChange={(e) => e.target.value !== '' && onRosterSizeChange(clamp(Number(e.target.value), 5, 50))}
                                    />
                                </div>
                                <input
                                    type="range"
                                    min={5}
                                    max={50}
                                    value={rosterSize}
                                    onChange={(e) => onRosterSizeChange(Number(e.target.value))}
                                />
                            </div>
                            <div className="slider-block">
                                <div className="slider-row">
                                    <Text size="caption" tone="secondary">
                                        Up: gymnasts each team puts on each event, every week
                                    </Text>
                                    <input
                                        type="number"
                                        className="slider-block__val-input"
                                        min={1}
                                        max={rosterSize}
                                        value={upCount}
                                        onChange={(e) => e.target.value !== '' && onUpCountChange(clamp(Number(e.target.value), 1, rosterSize))}
                                    />
                                </div>
                                <input type="range" min={1} max={rosterSize} value={upCount} onChange={(e) => onUpCountChange(Number(e.target.value))} />
                            </div>
                            <div className="slider-block">
                                <div className="slider-row">
                                    <Text size="caption" tone="secondary">
                                        Count: best scores that count on each event
                                    </Text>
                                    <input
                                        type="number"
                                        className="slider-block__val-input"
                                        min={1}
                                        max={upCount}
                                        value={countScore}
                                        onChange={(e) => e.target.value !== '' && onCountScoreChange(clamp(Number(e.target.value), 1, upCount))}
                                    />
                                </div>
                                <input type="range" min={1} max={upCount} value={countScore} onChange={(e) => onCountScoreChange(Number(e.target.value))} />
                            </div>

                            <Text tone="secondary">
                                Each team drafts <strong>{rosterSize}</strong> gymnasts. Every week they put up to <strong>{upCount}</strong> on each
                                event, and the best <strong>{countScore}</strong> scores on each event add up to the team score.
                            </Text>
                        </>
                    )}

                    {step === 2 && (
                        <>
                            <Heading level={2}>How is your league drafting?</Heading>
                            <div className="panel">
                                <div className="card-grid">
                                    <ChoiceCard
                                        selected={draftStyle === 'previously_drafted'}
                                        icon={<ClipboardTextIcon size={22} />}
                                        title="We draft ourselves"
                                        desc="Hold your draft on Discord or anywhere else. Then each player adds the gymnasts they drafted."
                                        onClick={() => setDraftStyle('previously_drafted')}
                                    />
                                    <ChoiceCard
                                        selected={draftStyle === 'autodraft'}
                                        icon={<SwapIcon size={22} />}
                                        title="Autodraft"
                                        desc={autodraftClosed ? `Closed for this season. It had to run by ${formatLock(autodraftDeadline())}.` : 'Each player ranks the gymnasts they want. At the time you set, the site drafts every team from those lists.'}
                                        disabled={autodraftClosed}
                                        onClick={() => setDraftStyle('autodraft')}
                                    />
                                    {LIVE_DRAFTS && (
                                        <ChoiceCard
                                            selected={draftStyle === 'live'}
                                            icon={<ClockIcon size={22} />}
                                            title="Live draft"
                                            desc={autodraftClosed ? `Closed for this season. It had to be by ${formatLock(autodraftDeadline())}.` : 'Everyone comes to the site at the time you set and takes turns picking on a clock.'}
                                            disabled={autodraftClosed}
                                            onClick={() => setDraftStyle('live')}
                                        />
                                    )}
                                </div>

                                {draftsOnSite && (
                                    <>
                                        <div className="toggle-block">
                                            <Text size="caption" tone="secondary">
                                                Pick order
                                            </Text>
                                            <div className="priority-list">
                                                {DRAFT_ORDER_OPTIONS.map((o) => {
                                                    const on = draftOrder === o.value;
                                                    return (
                                                        <button
                                                            type="button"
                                                            key={o.value}
                                                            className="priority-opt"
                                                            onClick={() => setDraftOrder(o.value)}
                                                        >
                                                            <span className={`priority-check${on ? ' priority-check--on' : ''}`}>
                                                                {on ? <CheckIcon size={12} /> : null}
                                                            </span>
                                                            <Text size="caption">{o.label}</Text>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        {draftStyle === 'autodraft' && (
                                            <div className="toggle-block">
                                                <Text size="caption" tone="secondary">
                                                    Which team goes first?
                                                </Text>
                                                <SegmentedToggle
                                                    size="sm"
                                                    value={firstPick}
                                                    onChange={setFirstPick}
                                                    options={[
                                                        { value: 'joined', label: 'First to join' },
                                                        { value: 'random', label: 'Random' }
                                                    ]}
                                                />
                                                <Text size="caption" tone="secondary">
                                                    {firstPick === 'random'
                                                        ? 'The site draws the team order when the draft runs.'
                                                        : 'Teams pick in the order they join. You can change it in League settings.'}
                                                </Text>
                                            </div>
                                        )}
                                        <DateTimePicker label={draftStyle === 'live' ? 'Live draft time' : 'Autodraft time'} value={autodraftStart} onChange={setAutodraftStart} />
                                        <p className={`cl-deadline${badDraftTime ? ' cl-deadline--error' : ''}`} role={badDraftTime ? 'alert' : undefined}>
                                            {autodraftInPast ? 'Pick a time that hasn’t passed. ' : autodraftTooLate ? 'Too late. ' : ''}The draft has to be by {formatLock(autodraftDeadline())}.
                                        </p>
                                    </>
                                )}
                            </div>
                        </>
                    )}

                    {step === 3 && (
                        <>
                            <Heading level={2}>How can rosters change after the draft?</Heading>
                            <Text tone="secondary">Teams swap gymnasts with the draft pool, which is everyone not on a team.</Text>

                            <div className="card-grid">
                                <ChoiceCard
                                    selected={isWaiver}
                                    icon={<SwapIcon size={22} />}
                                    title="Waiver wire"
                                    desc="Teams put in claims during the week. Once a week the site hands them out in order."
                                    onClick={() => setTradeMode('waiver')}
                                />
                                <ChoiceCard
                                    selected={!isWaiver}
                                    icon={<LockIcon size={22} />}
                                    title="Host-approved trades"
                                    desc="Teams ask you for a swap, and you approve or decline each one."
                                    onClick={() => setTradeMode('no_trades')}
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
                                                        <span className={`priority-check${on ? ' priority-check--on' : ''}`}>
                                                            {on ? <CheckIcon size={12} /> : null}
                                                        </span>
                                                        <Text size="caption">{o.label}</Text>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div className="toggle-block">
                                        <Text size="caption" tone="secondary">
                                            Can teams also ask you for an injury swap, outside of waivers?
                                        </Text>
                                        <SegmentedToggle
                                            size="sm"
                                            value={manualInjuryTrades}
                                            onChange={setManualInjuryTrades}
                                            options={[
                                                { value: 'No', label: 'No' },
                                                { value: 'Yes', label: 'Yes' }
                                            ]}
                                        />
                                    </div>
                                    {manualInjuryTrades === 'Yes' && (
                                        <div className="toggle-block">
                                            <Text size="caption" tone="secondary">
                                                Only for season-ending injuries (ACL, Achilles, surgery)?
                                            </Text>
                                            <SegmentedToggle
                                                size="sm"
                                                value={seasonEndingOnly}
                                                onChange={setSeasonEndingOnly}
                                                options={[
                                                    { value: 'No', label: 'No' },
                                                    { value: 'Yes', label: 'Yes' }
                                                ]}
                                            />
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}

                    <div className="wizard-footer">
                        {step === 0 ? (
                            <Button variant="tertiary" onClick={handleClose} disabled={submitting}>
                                Cancel
                            </Button>
                        ) : (
                            <Button variant="tertiary" onClick={goBack} disabled={submitting}>
                                ← Back
                            </Button>
                        )}
                        {step === 3 ? (
                            <Button onClick={handleCreate} disabled={submitting || badDraftTime}>
                                {submitting ? 'Creating' : 'Create league'}
                            </Button>
                        ) : (
                            <Button onClick={goNext} disabled={(step === 0 && !step0Valid) || (step === 2 && badDraftTime)}>
                                Next →
                            </Button>
                        )}
                    </div>
            </div>

            <p style={{ textAlign: 'center', marginTop: 16 }}>
                <Link to="/join" onClick={handleClose}>
                    Got an invite? Join a league instead
                </Link>
            </p>
        </Dialog>
    );
}
