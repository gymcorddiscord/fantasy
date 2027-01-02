import { DiscordPreview } from '../components/DiscordPreview';
import {
    DISCORD_CHANNEL,
    discordChannelUrl,
    fetchLeagueDiscord,
    LeagueDiscord,
    openLeagueChannel,
    postLeague,
    saveLeagueDetails,
    sheetLinkError,
    TimeCommitment,
    useDiscordPosting
} from '../lib/discord';
import { previewPost } from '../lib/discordPreview';
import { useNoStrayClose } from '../lib/useNoStrayClose';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { nameIdeas, themeIdea } from '../lib/leagueIdeas';
import { launchConfetti } from '../lib/confetti';
import { announceLeaguesChanged, queueSwitcherTour } from '../lib/firstRun';
import { markTipSeen } from '../lib/seenTips';
import {
    Button,
    ChatIcon,
    CheckIcon,
    ClipboardTextIcon,
    ClockIcon,
    CopyIcon,
    Dropdown,
    Heading,
    LockIcon,
    MagicWandIcon,
    SegmentedToggle,
    SwapIcon,
    Text,
    TextField,
    InjuryIcon
} from 'gymcord-design-system';
import { DateTimePicker } from '../components/DateTimePicker';
import { Dialog } from '../components/Dialog';
import { api, AVERAGES_SEASON, DraftOrder, DraftStyle, League, LeagueIcon, LeagueTeamNotSavedError, WaiverFirst, WaiverPriority } from '../lib/api';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { autodraftDeadline, formatLock, formatWhen, lockAt, now, zoneName } from '../lib/season';
import { justYou } from '../lib/predraft';
import { isQuicklySlow, LONGEST_TURN, SLOW_DRAFT_SHORT, slowDraftStart, turnShort } from '../lib/slowDraft';
import { LEAVE_OUT, OWN_THEME, OWN_THEME_SHORT, readyOnly, WHEEL_OPTIONS, WHEEL_SHORT, type Wheel } from '../lib/wheel';
import { useSeason } from '../lib/SeasonContext';
import { copyText } from '../lib/clipboard';
import { hasHostTrades, hasInjuryTrades, hasWaivers, INJURY_INCLUDED, INJURY_NEEDS_WAIVERS, INJURY_TRADES, noTradesLockText, toggleTrades, TRADE_CHOICE_LABEL, TradeChoice, WAIVER_FIRST_OPTIONS, waiverDayLabel, waiverFirst, waiverStartOptions } from '../lib/trades';
import { useModals } from '../lib/ModalsContext';
import { FORMATS, formatName, LeagueFormat, placeChoices, PlacedBy, SIDE_NAME_MAX, sideLabels, sideNameError } from '../lib/groups';
import { LeagueIconList, LeagueIconRow } from '../components/LeagueIconPicker';
import { ChoiceList } from '../components/ChoiceList';
import '../styles/announce.css';
import '../styles/groups.css';
import '../styles/slow-draft.css';
import { planSlowDraft, SlowDraftTime, SlowStartChoice, TurnTimeDropdown } from '../components/SlowDraftTime';
import { LIVE_DRAFTS } from '../lib/liveDraft';
import { checkPool, forWheel, inPool, PoolLimit, poolLabel, poolLimitReason, useDraftPool, teamsFitting, poolProblem } from '../lib/draftPool';
import { HardModeField } from '../components/HardModeField';
import { PostPicksField } from '../components/PostPicksField';
import { PitchField } from '../components/PitchField';
import { supabase } from '../lib/supabase';
import { MoreOptions } from '../components/MoreOptions';
import { DEFAULT_PICK_SECONDS, PickTimeToggle } from '../components/PickTimeToggle';
import { PoolLimitField } from '../components/PoolLimitField';
import { KindPicker } from '../components/EveryTeamField';
import { clashesWith, kindOf, teamsWithOneEach, useKinds } from '../lib/everyTeam';
import { DraftThemesField, NOT_WITH_THEMES, NOT_WITH_WHEEL, RotatingOnly, SpinThemes, type DraftThemes } from '../components/DraftThemesField';
import { RoundThemes } from '../components/RoundThemes';
import { checkRounds, fitRounds, savedRounds, useThemeFacts, WHEEL_PICKS, YOU_PICK, type Round } from '../lib/roundThemes';
import { limitName, nameCount } from '../lib/names';
import { USUAL_TEAMS } from '../lib/calendar';

/** How a league drafts. The last one is any draft outside the site. */
type Way = 'auto' | 'live' | 'slow' | 'own';
/** One topic each, in this order. */
type Page = 'draft' | 'own' | 'wheel' | 'pool' | 'every' | 'rounds' | 'kind' | 'sides' | 'score' | 'when' | 'trades' | 'waivers' | 'name' | 'team' | 'players' | 'check' | 'post';

const TOPICS: { name: string; pages: Page[] }[] = [
    { name: 'Draft', pages: ['draft', 'own', 'wheel', 'pool', 'every', 'rounds'] },
    { name: 'League', pages: ['kind', 'sides', 'score'] },
    { name: 'Draft time', pages: ['when'] },
    { name: 'Trades', pages: ['trades', 'waivers'] },
    { name: 'Names', pages: ['name', 'team'] },
    { name: 'Players', pages: ['players'] },
    { name: 'Check', pages: ['check', 'post'] }
];
const WAYS: Record<Way, { name: string; desc: string; icon: React.ReactNode; when: string }> = {
    auto: { name: 'Autodraft', desc: 'Players rank the gymnasts they want, and the site drafts for them.', icon: <MagicWandIcon size={22} />, when: 'When is the autodraft?' },
    live: { name: 'Live draft', desc: 'Everyone comes at the same time and takes turns picking on a clock.', icon: <ClockIcon size={22} />, when: 'When is the live draft?' },
    slow: { name: 'Slow draft', desc: SLOW_DRAFT_SHORT, icon: <ChatIcon size={22} />, when: 'When does the slow draft start?' },
    own: { name: 'We already drafted', desc: 'Or you’re using a Google Sheet. Players add their own gymnasts here.', icon: <ClipboardTextIcon size={22} />, when: 'Have you drafted yet?' }
};
const ALL_WAYS: Way[] = LIVE_DRAFTS ? ['auto', 'live', 'slow', 'own'] : ['auto', 'own'];
const PITCH_MAX = 500;

/** 8 PM a week from now, as a starting point for a draft in a Google Sheet. */
function nextWeekEvening(): Date {
    const d = now();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7, 20);
}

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

/** Who starts round one is WAIVER_FIRST_OPTIONS (lib/trades.ts); these say what happens after that, on the same night. */
export const WAIVER_PRIORITY_OPTIONS: { value: WaiverPriority; label: string }[] = [
    { value: 'reverse_snake', label: 'Snake: flips every round' },
    { value: 'reverse_rotating', label: 'Rotating: first team moves to the back' },
    { value: 'reverse_fixed', label: 'Fixed: same every round' }
];

/** 20 minutes from now for a live draft, within two hours for a slow draft, 4 days for an autodraft, to the next 5 minutes and never past the deadline. */
function defaultDraftStart(way: Way): Date {
    if (way === 'slow') return slowDraftStart(now());
    const d = now();
    if (way === 'live') d.setMinutes(d.getMinutes() + 20);
    else d.setDate(d.getDate() + 4);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    const latest = autodraftDeadline();
    return d.getTime() > latest.getTime() ? latest : d;
}

function clamp(value: number, min: number, max: number): number {
    if (Number.isNaN(value)) return min;
    return Math.min(max, Math.max(min, Math.round(value)));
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
    way?: string;
    /** One of several that can be picked together: shows a tick box. */
    multi?: boolean;
    selected: boolean;
    icon: React.ReactNode;
    title: string;
    desc: string;
    disabled?: boolean;
    onClick: () => void;
}

function ChoiceCard({ way, selected, multi, icon, title, desc, disabled, onClick }: ChoiceCardProps) {
    return (
        <button type="button" data-way={way} className={`choice-card${selected && !(multi && disabled) ? ' choice-card--selected' : ''}`} role={multi ? 'checkbox' : undefined} aria-checked={multi ? selected : undefined} aria-pressed={multi ? undefined : selected} disabled={disabled} onClick={onClick}>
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
    const { createLeagueOpen, createLeagueName, createLeaguePage, closeCreateLeague, openRoster } = useModals();
    const { user } = useAuth();
    const season = useSeason();
    const navigate = useNavigate();

    /** Which page, by its place in `pages`. */
    const [step, setStep] = useState(0);
    /** Opened from the check page: one page, then straight back. */
    const [editing, setEditing] = useState(false);
    /** Pages the host has been on, so an edit that adds one can't slip by. */
    const [seen, setSeen] = useState<string[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const [created, setCreated] = useState(false);
    // The league saved but the host's team didn't: the next try only adds the team.
    const [savedLeague, setSavedLeague] = useState<League | null>(null);
    const [createdLeague, setCreatedLeague] = useState<Awaited<ReturnType<typeof api.createLeague>>['league'] | null>(null);
    const [createdMembership, setCreatedMembership] = useState<Awaited<ReturnType<typeof api.createLeague>>['membership'] | null>(null);
    /** Its post on Discord, once it's up. */
    const [posted, setPosted] = useState<LeagueDiscord | null>(null);
    const [isPosted, setIsPosted] = useState(false);
    /** What didn't work after the league was saved, in the bot's words. */
    const [problem, setProblem] = useState<{ what: 'post' | 'channel'; text: string } | null>(null);
    const [lostDetails, setLostDetails] = useState<string | null>(null);
    const [linkCopied, setLinkCopied] = useState(false);
    const [codeCopied, setCodeCopied] = useState(false);

    const [typedName, setLeagueName] = useState<string | null>(null); // null until the host types one
    const [nameAt, setNameAt] = useState(0); // which of the filled-in names
    // From the host page, where people try out a name first.
    useEffect(() => {
        if (createLeagueOpen && createLeagueName) setLeagueName(limitName(createLeagueName, ''));
    }, [createLeagueOpen, createLeagueName]);
    const [typedTheme, setThemeText] = useState<string | null>(null);
    const [pitch, setPitch] = useState('');
    const [hostPlaying, setHostPlaying] = useState(true);
    const [teamName, setTeamName] = useState('');
    const [teamColors, setTeamColors] = useState<string[]>([]);
    const [leagueIcon, setLeagueIcon] = useState<LeagueIcon>('star');
    const [pickedFormat, setFormat] = useState<LeagueFormat>('solo');
    const [sideNames, setSideNames] = useState(['', '']);
    const [perSide, setPerSide] = useState(6);
    const [teamTotal, setTeamTotal] = useState(USUAL_TEAMS);
    const [placedBy, setPlacedBy] = useState<PlacedBy>('players');
    const [mySide, setMySide] = useState(1);
    const sides = sideLabels(sideNames);
    const [iconPickerOpen, setIconPickerOpen] = useState(false);

    useNoStrayClose(createLeagueOpen && !created, { escapeCloses: true });

    const [rosterSize, setRosterSize] = useState(20);
    const [upCount, setUpCount] = useState(10);
    const [countScore, setCountScore] = useState(5);
    const activePresetLabel = PRESETS.find((p) => p.rosterSize === rosterSize && p.upCount === upCount && p.countScore === countScore)?.label;

    // Null until the host picks one. Autodraft is the default while there's still time for a draft on the site.
    const [pickedWay, setWay] = useState<Way | null>(null);
    const autodraftClosed = season.now.getTime() >= autodraftDeadline().getTime();
    const way: Way = pickedWay ?? (autodraftClosed ? 'own' : 'auto');
    const slow = way === 'slow';
    const draftStyle: DraftStyle = way === 'auto' ? 'autodraft' : way === 'own' ? 'previously_drafted' : 'live';
    const draftsOnSite = way !== 'own';
    /** With a draft outside the site: is it over? */
    const [draftDone, setDraftDone] = useState(true);
    const alreadyDrafted = way === 'own' && draftDone;
    const usesSheet = way === 'own' && !draftDone;
    const [sheetLink, setSheetLink] = useState('');
    const [hasSheetTime, setHasSheetTime] = useState('Not set yet');
    const [sheetTime, setSheetTime] = useState(nextWeekEvening);
    const [draftOrder, setDraftOrder] = useState<DraftOrder>('snake');
    const [firstPick, setFirstPick] = useState<'joined' | 'random'>('random');
    // Null until the host picks a time, so the default follows the draft type and the clock.
    const [pickedDraftStart, setPickedDraftStart] = useState<Date | null>(null);
    /** A slow draft without a time: it starts once every spot is taken. */
    const [pickedWhenFull, setWhenFull] = useState(false);
    const whenFull = way === 'slow' && pickedWhenFull;
    const autodraftStart = pickedDraftStart ?? defaultDraftStart(way);

    const [pickSeconds, setPickSeconds] = useState(DEFAULT_PICK_SECONDS);
    /** A slow draft's time for each pick. Null: the site works it out. */
    const [slowPick, setSlowPick] = useState<number | null>(LONGEST_TURN);
    const [pickSecondsSaved, setPickSecondsSaved] = useState(true);

    const [pickedWheel, setWheel] = useState<Wheel | null>(null);
    /** Only where people take turns. */
    const draftWheel = draftStyle === 'live' ? pickedWheel : null;
    /** Everyone spins for their own theme on every turn, in place of a wheel for schools or gymnasts. */
    const [ownThemes, setOwnThemes] = useState(false);
    const themesOwn = ownThemes && draftStyle === 'live';
    /** A wheel on every turn. */
    const wheelie = draftWheel !== null || themesOwn;
    /** Wheelie leagues are always Solo, and aren't asked. The host's pick is kept in case they turn the wheel off again. */
    const format: LeagueFormat = wheelie ? 'solo' : pickedFormat;
    const sideError = format === 'versus' ? sideNameError(sideNames) : null;
    /** The wheel leaves out injured gymnasts and anyone who sat out last season. */
    const [wheelReadyOnly, setWheelReadyOnly] = useState(true);
    // Undefined until the host chooses who can be drafted. Until then that's everyone, or Division I with a wheel.
    const [pickedPool, setPoolLimit] = useState<PoolLimit | undefined>(undefined);
    const poolLimit = pickedPool !== undefined ? pickedPool : wheelie ? 'division:I' : null;
    /** Names of all leagues, so the filled-in name isn't one of them. */
    const [taken, setTaken] = useState<string[]>([]);
    const hostId = user?.id;
    useEffect(() => {
        if (!createLeagueOpen || !hostId) return;
        let gone = false;
        void supabase.from('leagues').select('name').order('id', { ascending: false }).then(({ data }) => {
            if (!gone && data) setTaken(data.map((l) => l.name as string));
        });
        return () => {
            gone = true;
        };
    }, [createLeagueOpen, hostId]);
    const [hardMode, setHardMode] = useState(false);
    const [postPicks, setPostPicks] = useState(false);
    /** Players draft names the host adds after the league is there. */
    const [aliasPick, setAliasPick] = useState(false);
    const [spinThemes, setSpinThemes] = useState(false);
    /** A wheel picks the themes, which needs someone to spin it. */
    const themesSpun = (spinThemes || ownThemes) && draftStyle === 'live';
    /** With one spin a round, everyone has to be first in a round sometime. */
    const turnOrder = themesSpun && !ownThemes ? 'rotating' : draftOrder;
    const aliases = draftsOnSite && !draftWheel && !themesSpun && aliasPick;
    const [themeWay, setThemeWay] = useState<DraftThemes>('none');
    const [rounds, setRounds] = useState<Round[]>([]);
    /** Every round has its own theme. */
    const byTheme = (themesSpun || themeWay === 'set') && draftsOnSite && !aliases;
    const [limiting, setLimiting] = useState(false);
    /** Every team has one of each. Not with a wheel, or limits that already say who's on every team. */
    const noneOfEach = draftWheel ? NOT_WITH_WHEEL : clashesWith(poolLimit);
    const oneEach = themeWay === 'each' && !themesSpun && draftsOnSite && !aliases && !noneOfEach;
    const [kinds, setKinds] = useState<string[]>([]);
    // Filled in from the rules, and they follow the rules until the host types their own.
    const names = nameIdeas(
        { way, quickly: slow && isQuicklySlow(whenFull ? season.now : autodraftStart), limit: pickedPool, format, wheelie: draftWheel !== null || themesSpun, themed: byTheme, oneOfEach: oneEach, aliases, hardMode: hardMode && draftsOnSite && !aliases },
        taken
    );
    const leagueName = typedName ?? names[nameAt % names.length];
    const themeText = typedTheme ?? themeIdea(pickedPool ?? null);
    const everyone = useDraftPool(null, limiting || poolLimit !== null || byTheme || oneEach);
    const facts = useThemeFacts(byTheme || limiting || poolLimit !== null);
    const poolNow = useMemo(() => everyone?.filter((g) => inPool(g, poolLimit)) ?? null, [everyone, poolLimit, facts]);
    const [pasting, setPasting] = useState(false);
    /** Without anyone a wheel leaves out. */
    const drafted = poolLimit && forWheel(poolLimit, readyOnly({ draftWheel, wheelReadyOnly }));
    const poolCheck = checkPool(drafted, everyone, { rosterSize, countScore, teams: 0 });

    // A small draft pool has room for fewer teams, and so do bigger teams. Whatever sets the limit says so on its page.
    const fits = poolLimit && everyone && poolCheck.ok ? teamsFitting(drafted, everyone, rosterSize) : 50;
    const kindIds = useKinds(oneEach);
    const kindTeams = oneEach && kinds.length > 0 && kindIds && everyone ? teamsWithOneEach(kinds, kindIds, everyone, poolLimit) : null;
    const room = Math.min(fits, kindTeams !== null && kindTeams >= 2 ? kindTeams : 50);
    const mostTeams = format === 'solo' ? room : room - (room % 2);
    // One player can have a Solo league to themselves, but a slow draft needs someone to take turns with.
    const fewestTeams = format === 'solo' && !slow ? 1 : 2;
    const wantedTeams = format === 'versus' ? perSide * 2 : Math.max(teamTotal, fewestTeams);
    const oneTeam = wantedTeams === 1;
    const teams = Math.min(wantedTeams, mostTeams);
    const poolSmall = mostTeams < 50 ? `No more than ${mostTeams} teams fit, because ${kindTeams !== null && kindTeams <= fits ? 'every team needs one of each on your list' : poolLimitReason(drafted)}.` : null;
    const kindProblem = !oneEach ? null : kinds.length > rosterSize ? `Teams have ${rosterSize} gymnasts, so pick ${rosterSize} or fewer.` : kindTeams !== null && kindTeams < 2 ? 'There aren’t enough of these for two teams. Take one off, or let more gymnasts into your draft pool.' : null;
    const roundChecks = useMemo(() => (byTheme ? checkRounds(fitRounds(rounds, rosterSize), poolNow, facts, teams) : []), [byTheme, rounds, rosterSize, poolNow, facts, teams]);
    const themed = byTheme ? savedRounds(rounds, rosterSize, draftWheel) : null;
    const onWheel = themed?.filter((r) => r.t).length ?? 0;

    /** Do they have all their players? */
    const [hasPlayers, setHasPlayers] = useState(false);
    const [commitment, setCommitment] = useState<TimeCommitment>('Normal');
    const [beginners, setBeginners] = useState(true);
    const [pickedChannel, setChannel] = useState<boolean | null>(null);
    const discordOn = useDiscordPosting();
    // A league that drafts elsewhere can be posted until the season starts. A league that has drafted has its players.
    const canPost = discordOn && !alreadyDrafted && !oneTeam && (draftsOnSite || season.phase === 'preseason');
    const posting = canPost && !hasPlayers;
    // Hosts who already have their players usually have a chat too. A slow draft needs the channel to tell people it's their turn.
    const isPrivate = discordOn && (slow || (canPost && (pickedChannel ?? posting)));
    const canPostPicks = way === 'live' && isPrivate;

    const [tradeMode, setTradeMode] = useState<TradeChoice>('waiver');
    const [waiverStart, setWaiverStart] = useState('2');
    const [manualInjuryTrades, setManualInjuryTrades] = useState(false);
    const [seasonEndingOnly, setSeasonEndingOnly] = useState(false);
    const [waiverProcessDay, setWaiverProcessDay] = useState('wed_2359');
    const [waiverPriority, setWaiverPriority] = useState<WaiverPriority>('reverse_snake');
    const [pickedFirst, setPickedFirst] = useState<WaiverFirst | null>(null);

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

    const autodraftTooLate = draftsOnSite && !whenFull && autodraftStart.getTime() > autodraftDeadline().getTime();
    const autodraftInPast = draftsOnSite && !whenFull && autodraftStart.getTime() <= season.now.getTime();
    const badDraftTime = autodraftTooLate || autodraftInPast;
    const slowPlan = { start: whenFull ? season.now : autodraftStart, teams, rosterSize, own: slowPick };
    const slowFits = !slow || planSlowDraft(slowPlan).fits;
    const week1Lock = lockAt(season.season, 1);
    const sheetAt = usesSheet && season.phase === 'preseason' && hasSheetTime === 'Pick a time' ? sheetTime : null;
    const sheetTimeError = !sheetAt
        ? null
        : sheetAt.getTime() <= season.now.getTime()
          ? 'Pick a time that hasn’t passed.'
          : sheetAt.getTime() > week1Lock.getTime()
            ? `Pick a time before Week 1 locks, ${formatLock(week1Lock)}.`
            : null;
    const linkError = usesSheet ? sheetLinkError(sheetLink) : null;
    const pitchLeft = PITCH_MAX - pitch.trim().length;
    const picksOwnSide = format === 'versus' && placedBy === 'players' && hostPlaying;
    const isWaiver = hasWaivers(tradeMode);
    // Until the week before it locks, a start week still works. A league made mid-season starts with the week that's open.
    const firstStart = Math.max(2, season.week);
    const waiverStartWeek = Math.max(firstStart, Number(waiverStart));
    const pickOrderNow =
        DRAFT_ORDER_OPTIONS.find((o) => o.value === turnOrder)!.label.split(' (')[0] +
        (firstPick === 'random' ? ', teams in random order' : ', first to join goes first');
    // Until the host picks one, waivers take turns the way the draft does.
    const waiverFirstNow = pickedFirst ?? (draftsOnSite && turnOrder === 'rotating' ? 'rotating' : 'snake');
    const waiverOrderNow = waiverFirst(waiverFirstNow).name;
    const injuryNow = !manualInjuryTrades ? 'No injury trades' : seasonEndingOnly ? 'Injury trades, only for season-ending injuries' : INJURY_TRADES;

    const shown: Partial<Record<Page, boolean>> = { own: !draftsOnSite, when: draftsOnSite, wheel: draftStyle === 'live', sides: format !== 'solo', every: oneEach, rounds: byTheme, waivers: isWaiver, players: canPost, post: posting };
    const topics = TOPICS.map((t) => ({ ...t, pages: t.pages.filter((p) => shown[p] !== false) })).filter((t) => t.pages.length > 0);
    const pages = topics.flatMap((t) => t.pages);
    const page = pages[Math.min(step, pages.length - 1)];
    const topic = topics.findIndex((t) => t.pages.includes(page));
    const TITLES: Record<Page, string> = {
        draft: 'How will you draft?',
        own: 'Have you drafted yet?',
        wheel: 'How do players pick?',
        pool: draftsOnSite ? 'Who can be drafted?' : draftDone ? 'Did your draft have any rules?' : 'Does your draft have any rules?',
        kind: wheelie ? 'How many teams?' : 'How do teams compete?',
        sides: format === 'versus' ? 'Who is on which side?' : 'Who plays with whom?',
        score: 'How do teams score?',
        every: 'What does every team need?',
        rounds: themesSpun ? 'Which themes are on the wheel?' : YOU_PICK,
        when: WAYS[way].when,
        trades: 'How do rosters change after the draft?',
        waivers: 'How do waiver wire trades work?',
        name: 'Name your league',
        team: 'Your team',
        players: 'Do you have all your players?',
        check: 'Check your league',
        post: 'Your Discord post'
    };
    /** What stops the host from going on. Checked for every page before the league is created, because a later answer can undo an earlier one. */
    const pageOk = (p: Page): boolean => {
        if (p === 'pool' || p === 'score') return poolCheck.ok && !pasting;
        if (p === 'every') return kinds.length > 0 && !kindProblem;
        if (p === 'rounds') return themed !== null && !roundChecks.some((c) => c.nobody || c.waiting);
        if (p === 'sides') return !sideError;
        if (p === 'own') return !linkError && !sheetTimeError;
        if (p === 'when') return !badDraftTime && slowFits;
        if (p === 'name') return leagueName.trim().length > 0;
        if (p === 'players') return hasPlayers || pitchLeft >= 0;
        if (p === 'team') return !hostPlaying || (teamName.trim().length > 0 && teamColors.length === 2);
        return true;
    };
    /** The same page asks something else after another answer changes, so it counts as a new one. */
    const topicKey = (p: Page) => (p === 'when' ? `when ${way}` : p === 'kind' && wheelie ? 'teams' : p === 'sides' ? `sides ${format}` : p === 'rounds' ? `rounds ${rosterSize}` : p);

    // Opened to point at something on one page. Closing it puts the form back at the start.
    useEffect(() => {
        if (!createLeaguePage) return;
        // The wheel, aliases and themes are only there for some ways to draft, so it shows one that has them all.
        const before = pickedWay;
        if (createLeaguePage !== 'draft') setWay('live');
        return () => {
            setWay(before);
            setStep(0);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [createLeaguePage]);
    useEffect(() => {
        if (createLeaguePage) setStep(Math.max(0, pages.indexOf(createLeaguePage)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [createLeaguePage, draftStyle]);

    // Each step starts at its top, not wherever the last one was scrolled to.
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [page, created]);

    /** To the check page, unless a page still needs an answer or hasn't been looked at. */
    function toCheck() {
        const been = [...seen, topicKey(page)];
        const end = pages.indexOf('check');
        const open = pages.findIndex((p, i) => i < end && (!pageOk(p) || !been.includes(topicKey(p))));
        setSeen(been);
        setEditing(open >= 0);
        setStep(open >= 0 ? open : end);
    }
    function goBack() {
        setFormError(null);
        if (editing) {
            setEditing(false);
            setStep(pages.indexOf('check'));
        } else setStep((s) => Math.max(0, Math.min(s, pages.length - 1) - 1));
    }
    function goNext() {
        if (!pageOk(page)) return;
        if (editing) return toCheck();
        // A page that asks something else since the host was there comes first, like the themes after the teams got bigger.
        if (pages[pages.indexOf(page) + 1] === 'check') return toCheck();
        setSeen((s) => [...s, topicKey(page)]);
        setStep(pages.indexOf(page) + 1);
    }
    function edit(p: Page) {
        setFormError(null);
        setEditing(true);
        setStep(pages.indexOf(p));
    }

    const startPicker = <DateTimePicker label={slow ? `Your time, ${zoneName(autodraftStart)}` : `${draftStyle === 'live' ? 'Live draft' : 'Autodraft'} time (your time, ${zoneName(autodraftStart)})`} value={autodraftStart} onChange={setPickedDraftStart} latest={autodraftDeadline()} />;
    /** On the page about how players pick. An autodraft doesn't have that page, so there it's with the draft time. */
    const pickOrder = (
        <MoreOptions title="Pick order" current={pickOrderNow}>
        {themesSpun && !themesOwn ? <RotatingOnly /> : (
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
        )}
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
    );

    /** The post as the bot will write it, before the league exists. */
    const preview = () =>
        previewPost(
            {
                name: leagueName.trim(),
                themeText,
                draftStyle,
                draftOrder: draftsOnSite ? turnOrder : null,
                randomDraftOrder: draftsOnSite && firstPick === 'random',
                poolLimit: poolLimit,
                autodraftStartAt: draftsOnSite && !whenFull ? autodraftStart.toISOString() : null,
                rosterSize,
                upCount,
                countScore,
                tradeMode: tradeMode === 'both' ? 'waiver' : tradeMode,
                waiverProcessDay,
                manualInjuryTrades: tradeMode === 'both' || manualInjuryTrades,
                seasonEndingOnly: tradeMode !== 'both' && seasonEndingOnly,
                anyReasonSwaps: tradeMode === 'both',
                waiverStartWeek,
                otherTradeRules: null,
                hardMode: draftsOnSite && hardMode && !aliases,
                aliasMode: aliases ? (hostPlaying ? 'site' : 'host') : null,
                format,
                sideNames: format === 'versus' ? sides : null,
                placedBy,
                slowDraft: slow,
                slowSeconds: slow ? slowPick : null,
                startWhenFull: whenFull,
                draftWheel,
                wheelReadyOnly,
                everyTeam: oneEach ? kinds : null,
                roundThemes: themed,
                themesSpun: themesSpun && !themesOwn,
                themesOwn
            },
            hostPlaying ? 1 : 0,
            user?.displayName ?? '',
            { pitch: pitch.trim(), timeCommitment: commitment, beginners, maxTeams: teams, draftAt: sheetAt, privateChannel: isPrivate, seconds: pickSeconds }
        );

    const discordFor = useRef<number | null>(null);
    /** Everything on Discord for a league that's saved. A problem here never loses the league: the last screen says so and offers another try. */
    async function setUpDiscord(league: League) {
        setProblem(null);
        discordFor.current = league.id;
        try {
            if (posting) {
                await postLeague(league.id, { pitch: pitch.trim(), timeCommitment: commitment, beginners, maxTeams: teams, channel: isPrivate, draftAt: sheetAt });
                // It's posted either way: without this, the page only misses its links.
                const now = await fetchLeagueDiscord(league.id).catch(() => null);
                if (discordFor.current !== league.id) return;
                setPosted(now);
                setIsPosted(true);
            } else if (isPrivate) {
                await openLeagueChannel(league.id);
            }
        } catch (e) {
            // The host may have closed this and started another league by now.
            if (discordFor.current !== league.id) return;
            setProblem({ what: posting ? 'post' : 'channel', text: (e as Error).message });
        }
    }

    /** Saved with the league, so posting it later doesn't ask again. The post saves most of it too, but not the link to the sheet. */
    async function saveDetails(league: League) {
        const lost = usesSheet && sheetLink.trim() ? 'The link to your sheet wasn’t saved. Add it in League settings, under Draft.' : posting ? null : 'Your pitch and league details weren’t saved.';
        try {
            await saveLeagueDetails(league.id, {
                pitch: pitch.trim().slice(0, PITCH_MAX), // too long only if they stopped looking for players
                timeCommitment: commitment,
                beginners,
                ...(usesSheet && { draftLink: sheetLink.trim(), draftAt: sheetAt }),
                ...(alreadyDrafted && { alreadyDrafted: true })
            });
            setLostDetails(null);
        } catch {
            setLostDetails(lost);
        }
    }

    async function tryDiscordAgain() {
        if (!createdLeague) return;
        setSubmitting(true);
        if (lostDetails) await saveDetails(createdLeague);
        await setUpDiscord(createdLeague);
        setSubmitting(false);
    }

    async function handleCreate() {
        const stuck = pages.findIndex((p) => !pageOk(p));
        if (stuck >= 0 && !savedLeague) return edit(pages[stuck]);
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
                draftOrder: draftsOnSite ? turnOrder : null,
                autodraftStartAt: draftsOnSite && !whenFull ? autodraftStart : null,
                pickSeconds: way !== 'live' || pickSeconds === DEFAULT_PICK_SECONDS ? null : pickSeconds,
                randomDraftOrder: draftsOnSite && firstPick === 'random',
                tradeMode: tradeMode === 'both' ? 'waiver' : tradeMode,
                manualInjuryTrades: tradeMode === 'both' || manualInjuryTrades,
                seasonEndingOnly: tradeMode !== 'both' && seasonEndingOnly,
                anyReasonSwaps: tradeMode === 'both',
                waiverStartWeek,
                waiverProcessDay: isWaiver ? waiverProcessDay : null,
                waiverPriority: isWaiver ? waiverPriority : null,
                waiverFirst: waiverFirstNow,
                leagueIcon,
                poolLimit,
                hardMode: draftsOnSite && hardMode,
                postPicks: canPostPicks && postPicks,
                aliases,
                format,
                sideNames: format === 'versus' ? sides : null,
                placedBy,
                maxTeams: teams,
                slowDraft: slow,
                slowSeconds: slow ? slowPick : null,
                startWhenFull: whenFull,
                everyTeam: oneEach ? kinds : null,
                draftWheel,
                roundThemes: themed,
                themesSpun: themesSpun && !themesOwn,
                themesOwn,
                wheelReadyOnly: draftWheel !== 'gymnast' || wheelReadyOnly,
                side: picksOwnSide ? mySide : null,
                savedLeague
            });
            setCreatedLeague(result.league);
            setCreatedMembership(result.membership);
            setPickSecondsSaved(result.pickSecondsSaved);
            await saveDetails(result.league);
            // Someone who has all their players doesn't need "Looking for players?" on the Draft page.
            if (canPost && hasPlayers) markTipSeen(`has-players:${result.league.id}`);
            // The host waits for the post. A private channel can be made while they read the last screen.
            if (posting) await setUpDiscord(result.league);
            else if (isPrivate) setUpDiscord(result.league);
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
                    hostPlaying ? "Your league was saved, but your team wasn't. Try again to add it." : "Your league was saved, but setup didn't finish. Try again."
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
        discordFor.current = null;
        setLostDetails(null);
        setStep(0);
        setSubmitting(false);
        setFormError(null);
        setCreated(false);
        setSavedLeague(null);
        setCreatedLeague(null);
        setCreatedMembership(null);
        setLinkCopied(false);
        setCodeCopied(false);
        setLeagueName(null);
        setNameAt(0);
        setThemeText(null);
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
        setWay(null);
        setEditing(false);
        setSeen([]);
        setPitch('');
        setDraftDone(true);
        setSheetLink('');
        setHasSheetTime('Not set yet');
        setSheetTime(nextWeekEvening());
        setHasPlayers(false);
        setCommitment('Normal');
        setBeginners(true);
        setChannel(null);
        setPosted(null);
        setIsPosted(false);
        setProblem(null);
        discordFor.current = null;
        setDraftOrder('snake');
        setFirstPick('random');
        setPickedDraftStart(null);
        setPickSeconds(DEFAULT_PICK_SECONDS);
        setPickSecondsSaved(true);
        setPoolLimit(undefined);
        setKinds([]);
        setPasting(false);
        setHardMode(false);
        setWheel(null);
        setThemeWay('none');
        setSpinThemes(false);
        setOwnThemes(false);
        setRounds([]);
        setWheelReadyOnly(true);
        setAliasPick(false);
        setTradeMode('waiver');
        setManualInjuryTrades(false);
        setSeasonEndingOnly(false);
        setWaiverProcessDay('wed_2359');
        setWaiverStart('2');
        setWaiverPriority('reverse_snake');
        setPickedFirst(null);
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
        if (addsRoster && draftDone) openRoster(id);
    }

    const wayCard = (w: Way) => {
        const closed = autodraftClosed && w !== 'own';
        return (
            <ChoiceCard
                key={w}
                way={w}
                selected={way === w}
                icon={WAYS[w].icon}
                title={WAYS[w].name}
                desc={closed ? `Closed for this season. It had to be by ${formatLock(autodraftDeadline())}.` : WAYS[w].desc}
                disabled={closed}
                onClick={() => setWay(w)}
            />
        );
    };

    const orderSays = `${DRAFT_ORDER_OPTIONS.find((o) => o.value === turnOrder)!.label.split(' (')[0]}, ${firstPick === 'random' ? 'random order' : 'first to join picks first'}`;
    /** Every answer, with the page it's on. */
    const answers: { page: Page; label: string; says: (string | false | null)[] }[] = [
        { page: 'draft', label: 'Draft', says: [way === 'own' ? (draftDone ? 'We already drafted' : 'Google Sheet') : WAYS[way].name, draftsOnSite && !aliases && `Hard mode ${hardMode ? 'on' : 'off'}`] },
        { page: 'wheel', label: 'Picking', says: [themesOwn ? OWN_THEME_SHORT : draftWheel ? WHEEL_SHORT[draftWheel] : 'Anyone in the draft pool', draftWheel === 'gymnast' && wheelReadyOnly && `Leaves out injured gymnasts and anyone who sat out ${AVERAGES_SEASON}`, themesSpun && !themesOwn && WHEEL_PICKS, orderSays] },
        { page: 'pool', label: draftsOnSite ? 'Draft pool' : 'Draft rules', says: [aliases ? 'Aliases' : poolLimit ? poolLabel(poolLimit) : draftsOnSite ? 'Anyone can be drafted' : 'None', aliases && (hostPlaying ? 'The site matches them to gymnasts' : 'You match them to gymnasts')] },
        { page: 'kind', label: wheelie ? 'Teams' : 'League', says: [`${wheelie ? '' : `${formatName(format)}, `}${oneTeam ? '1 team' : `${wheelie ? 'Up' : 'up'} to ${teams} teams`}`] },
        {
            page: 'sides',
            label: format === 'versus' ? 'Sides' : 'Partners',
            says: [format === 'versus' && `${sides[0]} against ${sides[1]}`, placeChoices(format).find((o) => o.value === placedBy)?.label ?? null]
        },
        { page: 'score', label: 'Scoring', says: [`${rosterSize} gymnasts, ${upCount} up, ${countScore} count`] },
        { page: 'every', label: 'Every team has', says: [kinds.map((id) => kindOf(id).name).join(', ')] },
        { page: 'rounds', label: 'Themes', says: [themesOwn ? `${rosterSize} on the wheel${rosterSize > onWheel ? `, ${rosterSize - onWheel} for anyone` : ''}` : themesSpun ? (onWheel === 1 ? '1 on the wheel' : `${onWheel} on the wheel`) : YOU_PICK] },
        {
            page: 'when',
            label: 'Draft time',
            says: [
                whenFull ? 'Starts when the league is full' : `${slow ? 'Starts ' : ''}${formatWhen(autodraftStart)}`,
                way === 'live' && `${pickSeconds % 60 ? `${pickSeconds} sec` : `${pickSeconds / 60} min`} per pick`,
                slow && slowFits && `No more than ${turnShort(planSlowDraft(slowPlan).seconds)} per pick`,
                way === 'auto' && orderSays
            ]
        },
        {
            page: 'own',
            label: 'Your draft',
            says: [draftDone ? 'Finished' : sheetAt ? formatWhen(sheetAt) : 'Time not set yet', usesSheet && (sheetLink.trim() ? 'Link to your sheet added' : 'No link to your sheet yet')]
        },
        { page: 'trades', label: 'Trades', says: [TRADE_CHOICE_LABEL[tradeMode], tradeMode === 'waiver' && injuryNow] },
        {
            page: 'waivers',
            label: 'Waivers',
            says: [`${waiverDayLabel(waiverProcessDay).split(',')[0]}s, from Week ${waiverStartWeek}`, `${waiverOrderNow} order`]
        },
        { page: 'name', label: 'Name', says: [leagueName.trim(), themeText.trim() ? `Theme: ${themeText.trim()}` : byTheme ? '' : 'No theme'] },
        { page: 'team', label: 'Your team', says: [hostPlaying ? teamName.trim() : 'You’re not playing'] },
        {
            page: 'players',
            label: 'Players',
            says: [
                hasPlayers ? 'You have all your players' : 'Looking for players',
                !hasPlayers && (pitch.trim() || 'No pitch'),
                !hasPlayers && `${commitment} time, ${beginners ? 'good' : 'not'} for beginners`,
                isPrivate ? 'Private Discord channel' : 'No private Discord channel',
                canPostPicks && postPicks && 'Picks posted after every round'
            ]
        }
    ];

    if (!createLeagueOpen) return null;

    if (created && createdLeague) {
        const channelUrl = discordChannelUrl(posted);
        const goOn = createdMembership?.isPlaying ? (draftsOnSite ? 'Go to my draft list' : addsRoster && draftDone ? 'Add my gymnasts' : 'Go to my league') : 'Go to my league';
        // Room for one team, and it's yours: nobody to invite or chat with.
        const onlyMe = createdMembership !== null && justYou({ ...createdMembership, league: createdLeague });
        const chat = problem ? 'Discord' : isPrivate ? 'Your private channel on Discord' : 'Discord, wherever you like';
        const copyLink = (
            <Button variant={isPosted || problem?.what === 'post' ? 'tertiary' : 'primary'} onClick={copyInviteLink} style={{ width: '100%' }}>
                {linkCopied ? 'Link copied' : 'Copy invite link'}
            </Button>
        );
        return (
            <Dialog open size="lg" ariaLabel="League created" onClose={handleClose}>
                <div className="wizard-panel create-success">
                    <span className="create-success__check">
                        <CheckIcon size={28} />
                    </span>
                    <Heading level={2}>{isPosted ? `${createdLeague.name} is in ${DISCORD_CHANNEL}` : `${createdLeague.name} is ready`}</Heading>
                    {!pickSecondsSaved && (
                        <p className="cl-deadline cl-deadline--error" role="alert">
                            {"The time for each pick didn't save. It's set to 1\u00a0minute, and you can change it on the Draft\u00a0tab."}
                        </p>
                    )}
                    {problem && (
                        <div className="cl-problem" role="alert">
                            <strong>{problem.what === 'post' ? 'It isn’t on Discord yet' : 'Your private channel isn’t ready yet'}</strong>
                            <p>{problem.text}</p>
                            <Button variant={problem.what === 'post' ? 'primary' : 'secondary'} disabled={submitting} onClick={tryDiscordAgain}>
                                {submitting ? 'Working' : 'Try again'}
                            </Button>
                        </div>
                    )}
                    {lostDetails && (
                        <div className="cl-problem" role="alert">
                            <strong>One thing didn’t save</strong>
                            <p>{lostDetails}</p>
                        </div>
                    )}
                    {isPosted ? (
                        <>
                            <Text tone="secondary">
                                People tap Join league on your post, then set up a team here.
                                {slow ? ' The bot adds them to your private channel and mentions each person when it’s their turn.' : isPrivate ? ' The bot adds them to your private channel.' : ''}
                            </Text>
                            {posted?.postUrl && (
                                <a className="gds-button gds-button--primary cl-wide" href={posted.postUrl} target="_blank" rel="noreferrer">
                                    See my post on Discord
                                </a>
                            )}
                        </>
                    ) : onlyMe ? null : (
                        <>
                            <Text tone="secondary">Send this link to your players. They'll log in with Discord{placedBy !== 'players' || format === 'solo' ? ' and set up a team.' : format === 'versus' ? ', set up a team and pick a side.' : ', set up a team and find a partner.'}</Text>
                            {copyLink}
                            <button type="button" className="copy-btn cl-code" onClick={copyInviteCode}>
                                {codeCopied ? 'Code copied' : 'Or share the code'} <strong>{createdLeague.joinCode}</strong>
                                {codeCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                            </button>
                        </>
                    )}

                    {/* Alone on this site, every row would say the same. */}
                    {!(onlyMe && draftsOnSite) && (
                        <dl className="cl-where" aria-label="Where everything happens">
                            <div>
                                <dt>Draft</dt>
                                <dd>{draftsOnSite ? 'Gymcord Fantasy' : draftDone ? 'Already done' : 'Your Google Sheet'}</dd>
                            </div>
                            {!onlyMe && (
                                <div>
                                    <dt>Chat</dt>
                                    <dd>
                                        {channelUrl ? (
                                            <a href={channelUrl} target="_blank" rel="noreferrer">
                                                {chat}
                                            </a>
                                        ) : (
                                            chat
                                        )}
                                    </dd>
                                </div>
                            )}
                            <div>
                                <dt>League</dt>
                                <dd>Gymcord Fantasy</dd>
                            </div>
                        </dl>
                    )}

                    <div className="wizard-footer wizard-footer--stacked">
                        <Button variant={onlyMe ? 'primary' : 'secondary'} onClick={createdMembership?.isPlaying ? handleNextStep : handleClose} style={{ width: '100%' }}>
                            {goOn}
                        </Button>
                        {isPosted && copyLink}
                        {!isPosted && addsRoster && draftDone && createdMembership?.isPlaying && (
                            <Button variant="tertiary" onClick={handleClose} style={{ width: '100%' }}>
                                Do this later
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
                    <div className="step-indicator">
                        <span className="step-indicator__text">
                            {topics[topic].name}, {topic + 1} of {topics.length}
                        </span>
                        <span className="step-indicator__bars" aria-hidden="true">
                            {topics.map((t) => {
                                const seen = t.pages.filter((p) => pages.indexOf(p) <= pages.indexOf(page)).length;
                                return <i key={t.name} style={{ background: `linear-gradient(to right, var(--text-primary) ${(seen / t.pages.length) * 100}%, var(--border-default) 0)` }} />;
                            })}
                        </span>
                    </div>
                </div>
                <Heading level={1}>{TITLES[page]}</Heading>

                <div className={page === 'name' ? 'wizard-panel cl-name' : 'wizard-panel'}>
                        {page === 'draft' && (
                            <>
                                <Text size="caption" tone="secondary">
                                    You can’t change this once it’s created.
                                </Text>
                                <div className="card-grid cl-choices cl-ways">{ALL_WAYS.map(wayCard)}</div>
                                {draftsOnSite && !aliases && <HardModeField value={hardMode} onChange={setHardMode} />}
                            </>
                        )}

                        {page === 'own' && (
                            <>
                                <ChoiceList
                                    label={TITLES.own}
                                    value={draftDone ? 'done' : 'sheet'}
                                    onChange={(v) => setDraftDone(v === 'done')}
                                    options={[
                                        { value: 'done', label: 'Yes, we already drafted' },
                                        { value: 'sheet', label: 'Not yet, we’re using a Google Sheet' }
                                    ]}
                                />
                                <Text tone="secondary">{draftDone ? 'Each player adds the gymnasts they already have.' : 'After your draft, each player adds their gymnasts here.'}</Text>
                                {usesSheet && (
                                    <TextField
                                        label="Link to your sheet (optional)"
                                        value={sheetLink}
                                        onChange={setSheetLink}
                                        placeholder="https://docs.google.com/spreadsheets/..."
                                        error={linkError ?? undefined}
                                        helperText="Only people in your league see it. You can add it later."
                                    />
                                )}
                                {usesSheet && season.phase === 'preseason' && (
                                    <div className="toggle-block">
                                        <Text size="caption" tone="secondary">
                                            Draft time
                                        </Text>
                                        <SegmentedToggle size="sm" value={hasSheetTime} onChange={setHasSheetTime} options={['Not set yet', 'Pick a time'].map((v) => ({ value: v, label: v }))} />
                                        {sheetAt && <DateTimePicker label={`Your draft (your time, ${zoneName(sheetTime)})`} value={sheetTime} onChange={setSheetTime} />}
                                        {sheetTimeError && (
                                            <p className="cl-deadline cl-deadline--error" role="alert">
                                                {sheetTimeError}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </>
                        )}

                        {page === 'wheel' && (
                            <>
                                <ChoiceList label={TITLES.wheel} value={themesOwn ? 'theme' : draftWheel ?? 'none'} onChange={(v) => (setOwnThemes(v === 'theme'), setWheel(v === 'none' || v === 'theme' ? null : v))} options={[WHEEL_OPTIONS[0], OWN_THEME, ...WHEEL_OPTIONS.slice(1)]} />
                                {draftWheel === 'gymnast' && (
                                    <label className="ls-check">
                                        <input type="checkbox" checked={wheelReadyOnly} onChange={(e) => setWheelReadyOnly(e.target.checked)} />
                                        <span>
                                            {LEAVE_OUT}
                                            <span className="ls-fine">Sat out means on a roster in {AVERAGES_SEASON} with no scores. Healthy freshmen stay in.</span>
                                        </span>
                                    </label>
                                )}
                                {themesOwn ? (
                                    <p className="cl-deadline">Every team gets each theme once, in its own random order. You choose the themes, like seniors or transfers, in a later step.</p>
                                ) : (
                                    <div className="cl-spin">
                                        <SpinThemes on={spinThemes} wheel={draftWheel} where="under “Who can be drafted?”" next="You choose which themes go on the wheel in a later step." onChange={setSpinThemes} />
                                    </div>
                                )}
                                {wheelie && (
                                    <Text tone="secondary">
                                        {draftWheel === 'school' && `You can pick anyone left at the school, even if she\u2019s injured or sat out ${AVERAGES_SEASON}. `}
                                        This is a wheelie draft.
                                        {pickedPool === undefined && ' It starts with only Division I in the draft pool, and you can choose others on the next page.'}
                                    </Text>
                                )}
                                {pickOrder}
                                <Text size="caption" tone="secondary">You can change all of this until the draft starts.</Text>
                            </>
                        )}

                        {page === 'pool' && !draftsOnSite && <Text tone="secondary">Like freshmen only, or one per school. Teams can only add gymnasts who fit.</Text>}
                        {page === 'pool' && (
                            <PoolLimitField onOpen={() => setLimiting(true)} value={poolLimit} onChange={setPoolLimit} everyone={everyone} check={poolCheck} onPending={setPasting} aliases={draftsOnSite ? { on: aliases, blocked: (draftWheel || themesSpun) && 'Doesn’t work with a wheel', set: setAliasPick, more: `You’ll add the aliases after you create the league.${hardMode ? ' Hard mode is off, because aliases already hide who everyone is.' : ''}` } : undefined} each={draftsOnSite ? { on: themeWay === 'each' && !themesSpun, blocked: draftWheel ? NOT_WITH_WHEEL : byTheme ? NOT_WITH_THEMES : null, alert: themeWay === 'each' && !themesSpun && noneOfEach ? 'Change this' : undefined, set: (on) => setThemeWay(on ? 'each' : 'none'), more: <p className="cl-deadline">You’ll pick the kinds on the next page.</p> } : undefined}>
                                {draftsOnSite && (
                                    <DraftThemesField
                                        value={themeWay}
                                        wheel={draftWheel}
                                        onChange={setThemeWay}
                                        spun={
                                            themesSpun && (
                                                <p className="cl-deadline">
                                                    {themesOwn ? 'Everyone spins for a theme on every turn' : WHEEL_PICKS}. You choose which themes go on it on the next page.{' '}
                                                    <button type="button" className="dl-link" onClick={() => setStep(pages.indexOf('wheel'))}>
                                                        Change how players pick
                                                    </button>
                                                </p>
                                            )
                                        }
                                    >
                                        {!themesSpun && <p className="cl-deadline">You’ll set the themes on the next page.</p>}
                                    </DraftThemesField>
                                )}
                            </PoolLimitField>
                        )}

                        {page === 'rounds' && (
                            <>
                                <p className="cl-deadline">{themesOwn ? 'Every team gets each of these once. “Anyone” means they can pick whoever they want.' : 'Pick a theme for at least one round. Rounds without one are open to anyone.'}</p>
                                <RoundThemes value={rounds} onChange={setRounds} size={rosterSize} teams={teams} wheel={draftWheel} spun={themesSpun} own={themesOwn} pool={poolNow} facts={facts} />
                                <Text size="caption" tone="secondary">Trades follow the themes too. You can change the themes until the draft starts.</Text>
                            </>
                        )}

                        {page === 'every' && <KindPicker value={kinds} onChange={setKinds} rosterSize={rosterSize} problem={kindProblem} teams={kindTeams !== null && kindTeams < 50 ? kindTeams : null} />}

                        {page === 'kind' && (
                            <>
                                {!wheelie && (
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
                                )}
                                {format === 'versus' ? (
                                    <NumberStepper label="Players on each side" hint={`${teams} players in the league`} value={teams / 2} min={Math.min(2, mostTeams / 2)} max={mostTeams / 2} onChange={setPerSide} />
                                ) : (
                                    <NumberStepper label="Teams in the league" hint={format === 'duel' ? 'Even numbers only' : oneTeam ? 'Just you. Change it anytime' : 'Change it anytime'} value={teams} min={fewestTeams} max={mostTeams} step={format === 'duel' ? 2 : 1} onChange={setTeamTotal} />
                                )}
                                {poolSmall && <p className="cl-deadline">{poolSmall}</p>}
                            </>
                        )}

                        {page === 'sides' && (
                            <>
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

                        {page === 'score' && (
                            <>
                                <div>
                                    <Text size="caption" tone="secondary">
                                        Pick a setup. You can change it later in League settings.
                                    </Text>
                                    <div className="preset-row" style={{ marginTop: 16 }}>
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
                                {kindProblem && (
                                    <p className="cl-deadline" role="status">
                                        {`Every team needs ${kinds.length} kinds of gymnast. You’ll look at that again before you finish.`}
                                    </p>
                                )}
                                {byTheme && !editing && !seen.includes(topicKey('rounds')) && (
                                    <p className="cl-deadline" role="status">
                                        {`Teams have ${rosterSize} gymnasts, so there are ${rosterSize} rounds now. You’ll look at your themes again before you finish.`}
                                    </p>
                                )}
                                {!poolCheck.ok ? (
                                    <p className="cl-deadline cl-deadline--error" role="alert">
                                        {poolProblem(poolLimit, poolCheck)}
                                    </p>
                                ) : (
                                    teams < wantedTeams && (
                                        <p className="cl-deadline" role="status">
                                            {`Your league now has room for ${teams} teams, not ${wantedTeams}. ${poolSmall}`}
                                        </p>
                                    )
                                )}
                            </>
                        )}

                        {page === 'when' && (
                            <div className="panel">
                                {slow ? (
                                    <SlowStartChoice whenFull={whenFull} onChange={setWhenFull}>
                                        {startPicker}
                                    </SlowStartChoice>
                                ) : startPicker}
                                {(!slow || badDraftTime) && (
                                    <p className={`cl-deadline${badDraftTime ? ' cl-deadline--error' : ''}`} role={badDraftTime ? 'alert' : undefined}>
                                    {autodraftInPast ? 'Pick a time that hasn’t passed. ' : autodraftTooLate ? 'Too late. ' : ''}The draft has to be by {formatLock(autodraftDeadline())}.
                                    {way === 'live' && !badDraftTime && ' Be here at that time: the draft starts when you tap Start draft.'}
                                    </p>
                                )}
                                {slow && !badDraftTime && slowFits && (
                                    <div className="toggle-block sd-choose">
                                        <span className="ls-label">Time for each pick</span>
                                        <TurnTimeDropdown own={slowPick} workedOut={planSlowDraft(slowPlan).workedOut} onChange={setSlowPick} />
                                    </div>
                                )}
                                {slow && !badDraftTime && <SlowDraftTime plan={slowPlan} whenFull={whenFull} wheel={draftWheel} />}
                                {way === 'live' && (
                                    <div className="toggle-block">
                                        <span className="ls-label">Time for each pick</span>
                                        <PickTimeToggle seconds={pickSeconds} onChange={setPickSeconds} />
                                        <Text size="caption" tone="secondary">
                                            You can change it until the draft starts.
                                        </Text>
                                    </div>
                                )}
                                {way === 'auto' && pickOrder}
                            </div>
                        )}

                        {page === 'trades' && (
                            <>
                                <Text tone="secondary">Teams swap gymnasts with the draft pool, which is everyone not on a team.</Text>

                                <div className="card-grid cl-choices cl-trades">
                                    <ChoiceCard
                                        multi
                                        selected={isWaiver}
                                        icon={<SwapIcon size={22} />}
                                        title="Waiver wire"
                                        desc="During the week, teams list the trades they want. Then the site goes through everyone’s list on waiver day."
                                        onClick={() => setTradeMode(toggleTrades(tradeMode, 'waiver'))}
                                    />
                                    <ChoiceCard
                                        multi
                                        selected={hasHostTrades(tradeMode)}
                                        icon={<ChatIcon size={22} />}
                                        title="Host-approved trades"
                                        desc="Teams ask you for a swap, and you decide."
                                        onClick={() => setTradeMode(toggleTrades(tradeMode, 'no_trades'))}
                                    />
                                    <ChoiceCard
                                        multi
                                        selected={hasInjuryTrades(tradeMode, manualInjuryTrades)}
                                        disabled={tradeMode !== 'waiver'}
                                        icon={<InjuryIcon size={22} />}
                                        title={INJURY_TRADES}
                                        desc={tradeMode === 'none' ? INJURY_NEEDS_WAIVERS : tradeMode === 'waiver' ? 'You approve swaps for injured gymnasts.' : INJURY_INCLUDED}
                                        onClick={() => setManualInjuryTrades(!manualInjuryTrades)}
                                    />
                                    {tradeMode === 'waiver' && manualInjuryTrades && (
                                        <label className="ls-check cl-under">
                                            <input type="checkbox" checked={seasonEndingOnly} onChange={(e) => setSeasonEndingOnly(e.target.checked)} />
                                            Only for season-ending injuries (ACL, Achilles, surgery)
                                        </label>
                                    )}
                                    <ChoiceCard
                                        multi
                                        selected={tradeMode === 'none'}
                                        icon={<LockIcon size={22} />}
                                        title="No trades"
                                        desc={`${noTradesLockText(draftStyle)}. After that, only you can move a gymnast, to fix a mistake.`}
                                        onClick={() => setTradeMode('none')}
                                    />
                                </div>
                            </>
                        )}

                        {page === 'waivers' && (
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
                                    title="Waiver order"
                                    current={waiverOrderNow}
                                >
                                    <div className="toggle-block">
                                        <span className="ls-label" id="waiver-first">Who goes first each week</span>
                                        <div className="priority-list" role="group" aria-labelledby="waiver-first">
                                            {WAIVER_FIRST_OPTIONS.map((o) => {
                                                const on = waiverFirstNow === o.value;
                                                return (
                                                    <button type="button" key={o.value} className="priority-opt" aria-pressed={on} onClick={() => setPickedFirst(o.value)}>
                                                        <span className={`priority-check cl-radio${on ? ' priority-check--on' : ''}`} />
                                                        <span className="wo-opt">
                                                            <Text size="caption">{o.label}</Text>
                                                            <Text size="caption" tone="secondary">{o.how}</Text>
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div className="toggle-block">
                                        <span className="ls-label">Order from round to round</span>
                                        <Dropdown value={waiverPriority} options={WAIVER_PRIORITY_OPTIONS} onChange={setWaiverPriority} />
                                        <Text size="caption" tone="secondary">
                                            Each time waivers run, every team gets one trade per round. This sets the order of the later rounds.
                                        </Text>
                                    </div>
                                </MoreOptions>
                            </div>
                        )}

                        {page === 'name' && (
                            <>
                                <TextField
                                    label="League name"
                                    value={leagueName}
                                    onChange={(v) => setLeagueName(limitName(v, leagueName))}
                                    helperText={nameCount(leagueName, true)}
                                    placeholder="e.g. Gymopoly"
                                    disabled={submitting}
                                />
                                {/* Not once they've typed one, so it can't be lost. */}
                                {!typedName?.trim() && (
                                    <div className="cl-idea">
                                        <button type="button" className="dl-link" disabled={submitting} onClick={() => { setLeagueName(null); setNameAt((n) => (n + 1) % names.length); }}>
                                            Another idea
                                        </button>
                                        <span className="sr-only" role="status">{nameAt > 0 && leagueName}</span>
                                    </div>
                                )}
                                <LeagueIconRow
                                    value={leagueIcon}
                                    onChange={setLeagueIcon}
                                    onShowAll={() => setIconPickerOpen(true)}
                                    colors={hostPlaying ? teamColors : []}
                                    disabled={submitting}
                                />
                                <MoreOptions title="Theme" current={themeText.trim() || 'None'}>
                                    <TextField label="Theme" value={themeText} onChange={setThemeText} placeholder="e.g. Academic Baddies Only" disabled={submitting} />
                                </MoreOptions>
                            </>
                        )}

                        {page === 'team' && (
                            <>
                                <label className="ls-check">
                                    <input type="checkbox" checked={hostPlaying} disabled={submitting} onChange={(e) => setHostPlaying(e.target.checked)} />
                                    I’m playing in this league too
                                </label>
                                {aliases && (
                                    <p className="cl-deadline">
                                        {hostPlaying
                                            ? 'The site will match the aliases to gymnasts at random, so nobody knows who’s who until the draft ends. If you’d rather match them yourself, uncheck this, but then you can’t have a team.'
                                            : 'You’ll match the aliases to gymnasts yourself. That’s why you can’t have a team here later.'}
                                    </p>
                                )}
                                {hostPlaying && (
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
                                )}
                            </>
                        )}

                        {page === 'players' && (
                            <>
                                <div className="cl-answers" role="group" aria-label={TITLES.players}>
                                    <button type="button" aria-pressed={!hasPlayers} onClick={() => setHasPlayers(false)}>
                                        Not yet
                                    </button>
                                    <button type="button" aria-pressed={hasPlayers} onClick={() => setHasPlayers(true)}>
                                        Yes
                                    </button>
                                </div>
                                <Text tone="secondary">
                                    {hasPlayers
                                        ? 'You’ll get an invite link to send them as soon as your league is created.'
                                        : `The bot can post your league in ${DISCORD_CHANNEL}. You’ll see the post before it goes up.`}
                                </Text>
                                {!hasPlayers && (
                                    <>
                                        <PitchField value={pitch} onChange={setPitch} left={pitchLeft} limit={poolLimit} disabled={submitting} />
                                        <div className="toggle-block">
                                            <Text size="caption" tone="secondary">
                                                Time commitment
                                            </Text>
                                            <SegmentedToggle size="sm" value={commitment} onChange={setCommitment} options={(['Low', 'Normal', 'High'] as const).map((v) => ({ value: v, label: v }))} />
                                        </div>
                                        <label className="ls-check">
                                            <input type="checkbox" checked={beginners} onChange={(e) => setBeginners(e.target.checked)} />
                                            Good for beginners
                                        </label>
                                    </>
                                )}
                                {slow ? (
                                    <p className="cl-note">Your league gets a private Discord channel, where the bot mentions each person when it’s their turn.</p>
                                ) : (
                                    <label className="ls-check">
                                        <input type="checkbox" checked={isPrivate} onChange={(e) => setChannel(e.target.checked)} />
                                        <span>
                                            Make a private Discord channel
                                            <span className="ls-fine">The bot adds people when they join your league.</span>
                                        </span>
                                    </label>
                                )}
                                {canPostPicks && <PostPicksField value={postPicks} onChange={setPostPicks} />}
                            </>
                        )}

                        {page === 'check' && (
                            <ul className="cl-check">
                                {answers
                                    .filter((a) => pages.includes(a.page))
                                    .sort((a, b) => pages.indexOf(a.page) - pages.indexOf(b.page))
                                    .map((a) => (
                                        <li key={a.page}>
                                            <button type="button" onClick={() => edit(a.page)} disabled={savedLeague !== null}>
                                                <strong>{a.label}</strong>
                                                <span>
                                                    {a.says.filter(Boolean).map((text) => (
                                                        <span key={String(text)}>{text}</span>
                                                    ))}
                                                </span>
                                                <em>Edit</em>
                                            </button>
                                        </li>
                                    ))}
                            </ul>
                        )}

                        {page === 'post' && (
                            <>
                                <Text tone="secondary">This is what people in {DISCORD_CHANNEL} will see. It doesn’t ping anyone, and you can edit it or take it down any time.</Text>
                                <DiscordPreview post={preview()} />
                            </>
                        )}

                        <div className="wizard-footer cl-foot">
                            {formError && (
                                <div className="form-error" role="alert">
                                    {formError}
                                </div>
                            )}
                            {pages.indexOf(page) === 0 && !editing ? (
                                <Button variant="tertiary" onClick={handleClose} disabled={submitting}>
                                    Cancel
                                </Button>
                            ) : (
                                <Button variant="tertiary" onClick={goBack} disabled={submitting || savedLeague !== null}>
                                    ← Back
                                </Button>
                            )}
                            {page === pages[pages.length - 1] ? (
                                <Button onClick={handleCreate} disabled={submitting}>
                                    {submitting ? 'Creating' : savedLeague ? 'Try again' : posting ? 'Create and post' : 'Create league'}
                                </Button>
                            ) : (
                                <Button onClick={goNext} disabled={!pageOk(page)}>
                                    {editing ? 'Done' : page === 'check' ? 'See my post' : 'Next →'}
                                </Button>
                            )}
                        </div>
                </div>
            </div>
        </Dialog>
    );
}
