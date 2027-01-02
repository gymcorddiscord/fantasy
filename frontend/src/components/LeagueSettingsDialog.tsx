import { hasHostTrades, hasInjuryTrades, hasWaivers, INJURY_TRADES, injuryTradesNote, noTradesLockText, toggleTrades, TRADE_CHOICE_LABEL, TradeChoice, tradeChoice, tradeRequestsOpen, WAIVER_FIRST_OPTIONS, waiverDayLabel, waiverFirst, waiversOpenAt, waiverStartOptions } from '../lib/trades';
import { useEffect, useMemo, useState } from 'react';
import { fetchAliasPool } from '../lib/aliases';
import { perSpin, TRADE_WHEEL_OPTIONS } from '../lib/tradeSpin';
import type { Wheel } from '../lib/wheel';
import { Button, Dropdown, SegmentedToggle, TextField } from 'gymcord-design-system';
import { slowDraftStart } from '../lib/slowDraft';
import { DateTimePicker } from './DateTimePicker';
import { SlowStartChoice } from './SlowDraftTime';
import { Dialog } from './Dialog';
import { autodraftDeadline, formatLock } from '../lib/season';
import { isPreDraft } from '../lib/predraft';
import { readyOnly, WHEEL_SHORT } from '../lib/wheel';
import { LeagueIconList } from './LeagueIconPicker';
import { League, LeagueIcon, WaiverFirst, WaiverPriority } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useSeason } from '../lib/SeasonContext';
import { LeagueTeam } from '../lib/standings';
import { NumberStepper, WAIVER_DAY_OPTIONS, WAIVER_PRIORITY_OPTIONS } from '../pages/CreateLeague';
import { themeIdea } from '../lib/leagueIdeas';
import { DraftThemesField, NOT_WITH_THEMES, NOT_WITH_WHEEL, ThemeWheelField, type DraftThemes, type ThemeWheel } from './DraftThemesField';
import { MoreOptions } from './MoreOptions';
import { RoundThemes } from './RoundThemes';
import { checkRounds, fitRounds, savedRounds, themesBy, useThemeFacts, type Round } from '../lib/roundThemes';
import { checkPool, forWheel, inPool, PoolLimit, poolLabel, poolLimitReason, teamsFitting, useDraftPool } from '../lib/draftPool';
import { HardModeField } from './HardModeField';
import { PostPicksField } from './PostPicksField';
import { PoolLimitField } from './PoolLimitField';
import { KindPicker } from './EveryTeamField';
import { clashesWith, teamsWithOneEach, useKinds } from '../lib/everyTeam';
import { TeamBadge } from './TeamBadge';
import { formatChanged, formatDraft, formatProblem, FormatSettings, movedTeams } from './FormatSettings';
import { saveFormat, sideLabels } from '../lib/groups';
import { setPartnerSwaps } from '../lib/partnerSwaps';
import { tradeErrorMessage } from '../lib/trades';
import { limitName, nameCount } from '../lib/names';
import { fetchLeagueDiscord, saveLeagueDetails, sheetLinkError } from '../lib/discord';

export type Section = 'basics' | 'format' | 'scoring' | 'trades' | 'order';

function Stepper({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; hint?: string }) {
    return (
        <div className="ls-stepper">
            <span className="ls-stepper__label">{label}</span>
            <div className="ls-stepper__ctl">
                <button type="button" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
                    −
                </button>
                <span className="ls-stepper__val" aria-live="polite">
                    {value}
                </span>
                <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
                    +
                </button>
            </div>
            {hint && <span className="ls-stepper__hint">{hint}</span>}
        </div>
    );
}

/**
 * Commissioner-only league settings. The database re-checks every rule
 * (commissioner only, roster can't shrink below a current roster, UP/COUNT
 * changes start next unlocked week), so this dialog just makes them clear.
 */
const showError = (p: HTMLElement | null) => p?.scrollIntoView({ block: 'nearest' });

export function LeagueSettingsDialog({
    startAt = 'basics',
    league,
    teams,
    rosterCounts,
    onClose,
    onSaved,
    onSaveFailed,
    onAliases,
    onDelete
}: {
    /** The tab it opens on. */
    startAt?: Section;
    league: League;
    teams: LeagueTeam[];
    /** How many gymnasts each team has, by team. Teams with none aren't in it. */
    rosterCounts: Map<number, number>;
    onClose: () => void;
    /** The pop-up says Saving until this is done. */
    onSaved: () => void | Promise<void>;
    /** Saving stopped partway, so some of it may be saved. */
    onSaveFailed?: () => void;
    /** Closes this and opens the page where the host adds aliases. */
    onAliases: () => void;
    onDelete: () => void;
}) {
    const season = useSeason();
    const [section, setSection] = useState<Section>(startAt);
    const maxRoster = Math.max(0, ...rosterCounts.values());
    const [name, setName] = useState(league.name);
    const [icon, setIcon] = useState<LeagueIcon>(league.leagueIcon);
    const [rosterSize, setRosterSize] = useState(league.rosterSize);
    const [up, setUp] = useState(league.upCount);
    const [count, setCount] = useState(league.countScore);
    const [tradeMode, setTradeMode] = useState<TradeChoice>(tradeChoice(league));
    const usesWaivers = hasWaivers(tradeMode);
    const [newBy, setNewBy] = useState<'none' | Wheel>(league.tradeWheel ?? 'none');
    const waiversStarted = league.tradeMode === 'waiver' && season.now.getTime() >= waiversOpenAt(league, season.season).getTime();
    const firstStart = Math.max(2, season.week);
    const [waiverStart, setWaiverStart] = useState(String(waiversStarted ? league.waiverStartWeek : Math.max(firstStart, league.waiverStartWeek)));
    const [waiverDay, setWaiverDay] = useState(league.waiverProcessDay ?? 'wed_2359');
    // A league already set to a day that's no longer offered still shows it, until the host picks another.
    const waiverDays = WAIVER_DAY_OPTIONS.map((o) => o.value);
    if (league.waiverProcessDay && !waiverDays.includes(league.waiverProcessDay)) waiverDays.push(league.waiverProcessDay);
    const [priority, setPriority] = useState<WaiverPriority>(league.waiverPriority ?? 'reverse_snake');
    const [goesFirst, setGoesFirst] = useState<WaiverFirst>(league.waiverFirst);
    const [lateAdds, setLateAdds] = useState(league.lateRosterAdds);
    // Stays as it is now if the host only turns off host-approved trades.
    const [injuryTrades, setInjuryTrades] = useState(tradeRequestsOpen(league));
    const takesRequests = hasInjuryTrades(tradeMode, injuryTrades);
    const [partnerSwaps, setPartnerSwapsOn] = useState(league.partnerSwaps);
    const [rules, setRules] = useState(league.otherTradeRules ?? '');
    const [removeInactive, setRemoveInactive] = useState(league.removeInactive);
    // What the league had when this opened, to tell what the host changed.
    const [savedFormat] = useState(() => formatDraft(league, teams));
    const [format, setFormat] = useState(savedFormat);
    const swapsChanged = format.format === 'duel' && partnerSwaps !== league.partnerSwaps;
    const formatDirty = formatChanged(format, savedFormat, teams);
    const formatError = formatDirty ? formatProblem(format, league, teams, season.phase === 'preseason') : null;
    // Null until the host changes it. No limit of the host's own means the site's 50.
    const [pickedTeams, setPickedTeams] = useState<number | null>(null);
    const savedTeams = league.maxTeams ?? 50;
    // The link to the league's Google Sheet. Null while loading, and for leagues without a draft in one.
    const [savedSheet, setSavedSheet] = useState<string | null>(null);
    const [sheetLink, setSheetLink] = useState('');
    const [hasChannel, setHasChannel] = useState(false);
    useEffect(() => {
        if (league.draftStyle === 'autodraft' || league.slowDraft) return;
        let gone = false;
        fetchLeagueDiscord(league.id).then((d) => {
            if (!gone) setHasChannel(Boolean(d?.channelId));
            if (gone || d?.alreadyDrafted || league.draftStyle !== 'previously_drafted') return;
            setSavedSheet(d?.draftLink ?? '');
            setSheetLink(d?.draftLink ?? '');
        });
        return () => {
            gone = true;
        };
    }, [league.id, league.draftStyle, league.slowDraft]);
    const sheetChanged = savedSheet !== null && sheetLink.trim() !== savedSheet;
    const sheetError = sheetChanged ? sheetLinkError(sheetLink) : null;
    const [order, setOrder] = useState<LeagueTeam[]>(teams);
    const [orderDirty, setOrderDirty] = useState(false);
    const canSetDraftTime = isPreDraft(league);
    const canRandomize = canSetDraftTime;
    const canPostPicks = canSetDraftTime && league.draftStyle === 'live' && !league.slowDraft && hasChannel;
    const [randomOrder, setRandomOrder] = useState(canRandomize && league.randomDraftOrder);
    const randomChanged = canRandomize && randomOrder !== league.randomDraftOrder;
    // Fixed once the draft starts, or once Week 1 locks for a draft held elsewhere.
    const canLimitPool = canSetDraftTime || (league.draftStyle === 'previously_drafted' && season.phase === 'preseason');
    const canFillSpots = league.draftStyle === 'previously_drafted' && season.phase === 'preseason';
    const [placeholders, setPlaceholders] = useState(league.placeholders);
    /** Leagues that drafted here spin for new gymnasts if they drafted with a wheel. */
    const canSpin = league.draftStyle === 'previously_drafted' && tradeMode !== 'none' && !placeholders;
    const shortTeams = teams.map((t) => ({ name: t.teamName, has: rosterCounts.get(t.memberId) ?? 0 })).filter((t) => t.has < rosterSize);
    const [poolLimit, setPoolLimit] = useState<PoolLimit>(league.poolLimit);
    const [hardMode, setHardMode] = useState(league.hardMode);
    const [postPicks, setPostPicks] = useState(league.postPicks);
    const [aliases, setAliases] = useState(league.aliasMode !== null);
    const hostPlays = teams.some((t) => t.userId === league.commissionerId);
    const [aliasesLeft, setAliasesLeft] = useState<number | null>(null);
    const countAliases = section === 'trades' && league.aliasMode !== null;
    useEffect(() => {
        // Only a number to help the host, so without it the rest still works.
        if (countAliases) fetchAliasPool(league.id).then((p) => setAliasesLeft(p.aliases.filter((a) => a.name && !a.gymnastId).length), () => {});
    }, [countAliases, league.id]);
    const [limiting, setLimiting] = useState(false);
    /** Aliases say who can be drafted, so there are no themes. */
    const canTheme = !aliases && canSetDraftTime && league.draftStyle !== 'previously_drafted';
    const [themeWay, setThemeWay] = useState<DraftThemes>(league.everyTeam ? 'each' : !league.roundThemes || themesBy(league) !== 'set' ? 'none' : 'set');
    const canSpinThemes = canTheme && league.draftStyle === 'live';
    const savedWheel: ThemeWheel = league.themesOwn ? 'own' : league.themesSpun ? 'spun' : 'none';
    const [themeWheel, setThemeWheel] = useState<ThemeWheel>(savedWheel);
    /** A wheel picks the themes: one for each round, or one for every turn. */
    const themesSpun = canSpinThemes && themeWheel !== 'none';
    const own = canSpinThemes && themeWheel === 'own';
    const [rounds, setRounds] = useState<Round[]>(league.roundThemes ?? []);
    /** Every team has one of each. A wheel can't go with it. */
    const oneEach = canTheme && !themesSpun && themeWay === 'each';
    const noneOfEach = league.draftWheel ? NOT_WITH_WHEEL : clashesWith(poolLimit);
    const [kinds, setKinds] = useState<string[]>(league.everyTeam ?? []);
    const kindIds = useKinds(oneEach);
    const byTheme = canTheme && (themesSpun || themeWay === 'set');
    const everyone = useDraftPool(null, limiting || poolLimit !== null || byTheme || oneEach);
    const facts = useThemeFacts(byTheme || limiting || poolLimit !== null);
    const poolNow = useMemo(() => everyone?.filter((g) => inPool(g, poolLimit)) ?? null, [everyone, poolLimit, facts]);
    const themed = byTheme ? savedRounds(rounds, rosterSize, league.draftWheel) : null;
    const roundChecks = useMemo(() => (byTheme ? checkRounds(fitRounds(rounds, rosterSize), poolNow, facts, teams.length) : []), [byTheme, rounds, rosterSize, poolNow, facts, teams.length]);
    const themeError = !byTheme ? null : !themed ? (themesSpun ? 'Pick at least one theme, or turn the wheel off in How players pick.' : 'Pick a theme for at least one round, or choose No themes.') : roundChecks.some((c) => c.nobody) ? 'Nobody in the draft pool fits one of the themes.' : null;
    const themesChanged = canTheme && JSON.stringify(themed) !== JSON.stringify(league.roundThemes && savedRounds(league.roundThemes, rosterSize, league.draftWheel));
    const [pasting, setPasting] = useState(false);
    /** Without anyone a wheel leaves out, until the draft. */
    const drafted = poolLimit && forWheel(poolLimit, isPreDraft(league) && readyOnly(league));
    const poolCheck = checkPool(drafted, everyone, { rosterSize, countScore: count, teams: teams.length });
    const kindTeams = canTheme && oneEach && kinds.length > 0 && kindIds && everyone ? teamsWithOneEach(kinds, kindIds, everyone, poolLimit) : null;
    const kindProblem = !canTheme || !oneEach ? null : (noneOfEach?.replace(/$/, '.') ?? (kinds.length > rosterSize ? `Teams have ${rosterSize} gymnasts, so pick ${rosterSize} or fewer.` : kindTeams !== null && kindTeams < Math.max(2, teams.length) ? `There aren’t enough of these for ${Math.max(2, teams.length)} teams. Take one off, or let more gymnasts into your draft pool.` : null));
    const themeBad = canTheme && oneEach && (kinds.length === 0 || kindProblem !== null);
    // Sides and partners need an even number. A side that's fuller than the other needs as much room on both.
    const teamStep = format.format === 'solo' ? 1 : 2;
    const fullestSide = format.format === 'versus' ? Math.max(...[1, 2].map((s) => teams.filter((t) => format.of[t.memberId] === s).length)) : 0;
    // One player can have a Solo league to themselves, but not a slow draft: that needs someone to take turns with.
    const fewestTeams = Math.max(format.format === 'solo' && !league.slowDraft ? 1 : 2, Math.ceil(teams.length / teamStep) * teamStep, fullestSide * 2);
    const fits = poolLimit && everyone ? teamsFitting(drafted, everyone, rosterSize) : 50;
    const mostTeams = Math.max(fewestTeams, fits - (fits % teamStep));
    const maxTeams = Math.min(mostTeams, Math.max(fewestTeams, Math.ceil((pickedTeams ?? savedTeams) / teamStep) * teamStep));
    // A new format can need more room than the league had, so that saves too.
    const maxTeamsChanged = (pickedTeams !== null || (formatDirty && fewestTeams > savedTeams)) && maxTeams !== savedTeams;
    const [draftAt, setDraftAt] = useState<Date>(() => (league.autodraftStartAt ? new Date(league.autodraftStartAt) : league.slowDraft ? slowDraftStart(season.now) : autodraftDeadline()));
    const draftDeadline = autodraftDeadline();
    /** A slow draft without a time: it starts once every spot is taken. */
    const [whenFull, setWhenFull] = useState(league.startWhenFull);
    // Without a time, the picker shows the deadline, or in a slow draft the usual start. That isn't a choice until it's touched.
    const [firstDraftAt] = useState(() => draftAt.getTime());
    const draftTimeChangedRaw = () => !whenFull && (draftAt.getTime() !== firstDraftAt || league.startWhenFull);
    const draftTooLate = canSetDraftTime && draftTimeChangedRaw() && draftAt.getTime() > draftDeadline.getTime();
    const draftInPast = canSetDraftTime && draftTimeChangedRaw() && draftAt.getTime() <= season.now.getTime();
    const draftTimeChanged = canSetDraftTime && draftTimeChangedRaw();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (up > rosterSize) setUp(rosterSize);
    }, [rosterSize, up]);
    useEffect(() => {
        if (count > up) setCount(up);
    }, [up, count]);

    const seasonStarted = season.phase !== 'preseason';
    const scoringChanged = up !== league.upCount || count !== league.countScore;

    const patch = useMemo(() => {
        const p: Record<string, unknown> = {};
        if (name.trim() !== league.name) p.name = name.trim();
        if (icon !== league.leagueIcon) p.league_icon = icon;
        if (rosterSize !== league.rosterSize) p.roster_size = rosterSize;
        if (up !== league.upCount) p.up_count = up;
        if (count !== league.countScore) p.count_score = count;
        const savedMode = tradeMode === 'both' ? 'waiver' : tradeMode;
        if (savedMode !== league.tradeMode) p.trade_mode = savedMode;
        if (usesWaivers && waiverDay !== league.waiverProcessDay) p.waiver_process_day = waiverDay;
        if (usesWaivers && Number(waiverStart) !== league.waiverStartWeek) p.waiver_start_week = Number(waiverStart);
        if (usesWaivers && priority !== league.waiverPriority) p.waiver_priority = priority;
        if (usesWaivers && goesFirst !== league.waiverFirst) p.waiver_first = goesFirst;
        if (lateAdds !== league.lateRosterAdds) p.late_roster_adds = lateAdds;
        if (usesWaivers) {
            if (takesRequests !== league.manualInjuryTrades) p.manual_injury_trades = takesRequests;
            if ((tradeMode === 'both') !== league.anyReasonSwaps) p.any_reason_swaps = tradeMode === 'both';
        } else if (league.anyReasonSwaps) {
            p.any_reason_swaps = false;
            p.manual_injury_trades = false;
        }
        if (canSpin && !aliases && newBy !== (league.tradeWheel ?? 'none')) p.trade_wheel = newBy === 'none' ? '' : newBy;
        if (rules.trim() !== (league.otherTradeRules ?? '')) p.other_trade_rules = rules.trim();
        // An empty value turns the limit off.
        if (poolLimit !== league.poolLimit) {
            p.pool_limit = poolLimit ?? '';
            // A theme that was filled in from the limit goes along with it. One the host typed stays.
            if (league.themeText && league.themeText === themeIdea(league.poolLimit)) p.theme_text = themeIdea(poolLimit);
        }
        const every = oneEach ? kinds : [];
        if (canTheme && every.join() !== (league.everyTeam ?? []).join()) p.every_team = every;
        if (themesChanged) p.round_themes = themed;
        if (byTheme && (themesSpun && !own) !== league.themesSpun) p.themes_spun = themesSpun && !own;
        if (byTheme && own !== league.themesOwn) p.themes_own = own;
        if (hardMode !== league.hardMode && !aliases) p.hard_mode = hardMode;
        if (postPicks !== league.postPicks) p.post_picks = postPicks;
        // Not while the choice is out of sight, for example with No trades.
        if ((canSpin || league.draftStyle !== 'previously_drafted') && aliases !== (league.aliasMode !== null)) p.alias_mode = aliases ? (hostPlays ? 'site' : 'host') : '';
        if (draftTimeChanged) p.autodraft_start_at = draftAt.toISOString();
        if (whenFull && !league.startWhenFull) p.start_when_full = true;
        return p;
    }, [name, icon, rosterSize, up, count, tradeMode, usesWaivers, waiverDay, waiverStart, priority, goesFirst, lateAdds, takesRequests, canSpin, newBy, rules, league, poolLimit, hardMode, postPicks, aliases, hostPlays, draftTimeChanged, draftAt, whenFull, themesChanged, themed, byTheme, themesSpun, own, oneEach, kinds, canTheme]);

    const dirty = Object.keys(patch).length > 0 || formatDirty || orderDirty || randomChanged || removeInactive !== league.removeInactive || swapsChanged || placeholders !== league.placeholders || maxTeamsChanged || sheetChanged;

    function moveTeam(i: number, dir: -1 | 1) {
        const j = i + dir;
        if (j < 0 || j >= order.length) return;
        const next = [...order];
        [next[i], next[j]] = [next[j], next[i]];
        setOrder(next);
        setOrderDirty(true);
    }

    const canSave = dirty && !busy && name.trim().length >= 2 && !(draftTimeChanged && (draftTooLate || draftInPast)) && poolCheck.ok && !pasting && !themeBad && !themeError && !formatError && !sheetError;

    async function save(next?: () => void) {
        setBusy(true);
        setError(null);
        try {
            if (Object.keys(patch).length > 0) {
                const { error: e } = await supabase.rpc('update_league_settings', { p_league: league.id, p_patch: patch });
                if (e) throw e;
            }
            if (sheetChanged) await saveLeagueDetails(league.id, { draftLink: sheetLink.trim() });
            if (formatDirty) {
                await saveFormat(league.id, format.format, format.format === 'versus' ? sideLabels(format.names) : null, format.placedBy, movedTeams(format, savedFormat, teams));
            }
            // After the format, which decides whether an odd number works.
            if (maxTeamsChanged) {
                const { error: e } = await supabase.rpc('set_team_limit', { p_league: league.id, p_teams: maxTeams });
                if (e) throw e;
            }
            if (removeInactive !== league.removeInactive) {
                const { error: e } = await supabase.rpc('set_remove_inactive', { p_league: league.id, p_on: removeInactive });
                if (e) throw e;
            }
            if (swapsChanged) await setPartnerSwaps(league.id, partnerSwaps);
            if (placeholders !== league.placeholders) {
                const { error: e } = await supabase.rpc('set_placeholders', { p_league: league.id, p_on: placeholders });
                if (e) throw e;
            }
            if (randomOrder) {
                if (randomChanged) {
                    const { error: e } = await supabase.rpc('use_random_draft_order', { p_league: league.id });
                    if (e) throw e;
                }
            } else if (orderDirty || randomChanged) {
                // Saving an order also turns the random draw off.
                const { error: e } = await supabase.rpc('set_draft_order', { p_league: league.id, p_member_ids: order.map((t) => t.memberId) });
                if (e) throw e;
            }
            await onSaved();
            next?.();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
            onSaveFailed?.();
        }
    }

    return (
        <Dialog
            open
            size="lg"
            onClose={() => !busy && onClose()}
            title="League settings"
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose} disabled={busy}>
                        Cancel
                    </Button>
                    <Button disabled={!canSave} onClick={() => save()}>
                        {busy ? 'Saving' : 'Save changes'}
                    </Button>
                </>
            }
        >
            <div className="ls">
                <SegmentedToggle
                    size="sm"
                    value={section}
                    onChange={setSection}
                    options={[
                        { value: 'basics' as Section, label: 'Basics' },
                        // Wheelie leagues are Solo. One from before that with sides or partners keeps its settings.
                        ...((league.draftWheel || league.themesOwn) && league.format === 'solo' ? [] : [{ value: 'format' as Section, label: 'Format' }]),
                        { value: 'scoring' as Section, label: 'Scoring' },
                        { value: 'trades' as Section, label: 'Trades' },
                        { value: 'order' as Section, label: canSetDraftTime || canLimitPool ? 'Draft' : 'Order' }
                    ]}
                />

                {section === 'basics' && (
                    <div className="ls-section">
                        <TextField label="League name" value={name} onChange={(v) => setName(limitName(v, name))} helperText={nameCount(name)} />
                        <NumberStepper
                            label="Teams in the league"
                            hint={[
                                `${teams.length} ${teams.length === 1 ? 'has' : 'have'} joined`,
                                teamStep === 2 && 'Even numbers only',
                                fits < 50 && maxTeams === mostTeams && `No more than ${mostTeams}, because ${poolLimitReason(drafted)}`
                            ].filter(Boolean).join('. ')}
                            value={maxTeams}
                            min={fewestTeams}
                            max={mostTeams}
                            step={teamStep}
                            onChange={setPickedTeams}
                        />
                        <span className="ls-label" style={{ marginTop: 8 }}>Icon</span>
                        <LeagueIconList value={icon} onChange={setIcon} />
                        <div className="ls-delete">
                            <span className="ls-label">Delete this league</span>
                            <p className="ls-fine">Removes it for everyone, with every team and score.</p>
                            <Button variant="secondary" onClick={onDelete}>
                                Delete league
                            </Button>
                        </div>
                    </div>
                )}

                {section === 'format' && <FormatSettings league={league} teams={teams} value={format} onChange={setFormat} />}

                {section === 'scoring' && (
                    <div className="ls-section">
                        <div className="ls-steppers">
                            <Stepper
                                label="Gymnasts per team"
                                value={rosterSize}
                                min={Math.max(5, maxRoster)}
                                max={50}
                                onChange={setRosterSize}
                                hint={maxRoster > 5 ? `Can't go below ${maxRoster}, the biggest roster now` : undefined}
                            />
                            <Stepper label="Up" value={up} min={1} max={rosterSize} onChange={setUp} hint="gymnasts on each event, every week" />
                            <Stepper label="Count" value={count} min={1} max={up} onChange={setCount} hint="best scores that count on each event" />
                        </div>
                        {scoringChanged && seasonStarted && (
                            <p className="ls-warn">
                                The new Up and Count start with Week {season.week}. Weeks that already locked keep the old rules.
                                {up < league.upCount && ` Teams with more than ${up} up on an event in Week ${season.week} or later lose their newest extra picks.`}
                            </p>
                        )}
                        {scoringChanged && !seasonStarted && up < league.upCount && (
                            <p className="ls-warn">Teams with more than {up} up on an event lose their newest extra picks.</p>
                        )}
                    </div>
                )}

                {section === 'trades' && (
                    <div className="ls-section">
                        <div className="ls-field" role="group" aria-label="How rosters change">
                            <span className="ls-label">How rosters change (pick all you want, or no trades)</span>
                            <label className="ls-check">
                                <input type="checkbox" checked={usesWaivers} onChange={() => setTradeMode(toggleTrades(tradeMode, 'waiver'))} />
                                {TRADE_CHOICE_LABEL.waiver}
                            </label>
                            <label className="ls-check">
                                <input type="checkbox" checked={hasHostTrades(tradeMode)} onChange={() => setTradeMode(toggleTrades(tradeMode, 'no_trades'))} />
                                {TRADE_CHOICE_LABEL.no_trades}
                            </label>
                            <label className="ls-check">
                                <input type="checkbox" checked={takesRequests} disabled={tradeMode !== 'waiver'} onChange={(e) => setInjuryTrades(e.target.checked)} />
                                <span>
                                    <span>{INJURY_TRADES}</span>
                                    <span className="ls-fine">{injuryTradesNote(tradeMode, league, placeholders, season.phase === 'preseason')}</span>
                                </span>
                            </label>
                            <label className="ls-check">
                                <input type="checkbox" checked={tradeMode === 'none'} onChange={() => setTradeMode('none')} />
                                {TRADE_CHOICE_LABEL.none}
                            </label>
                        </div>
                        {tradeMode !== 'none' && format.format === 'solo' && (
                            <div className="ls-field" role="group" aria-label="Inactive teams">
                                <span className="ls-label">Inactive teams</span>
                                <label className="ls-check">
                                    <input type="checkbox" checked={removeInactive} onChange={(e) => setRemoveInactive(e.target.checked)} />
                                    Remove a team with no lineup 3 weeks in a row, so its gymnasts go back to the draft pool. You can bring it back.
                                </label>
                            </div>
                        )}
                        {canSpin && (
                            <div className="ls-field" role="radiogroup" aria-label="How teams add a gymnast">
                                <span className="ls-label">How teams add a gymnast</span>
                                {TRADE_WHEEL_OPTIONS.map(({ value, label }) => (
                                    <label key={value} className="ls-check ls-check--one">
                                        <input
                                            type="radio"
                                            name="trade-wheel"
                                            checked={!aliases && newBy === value}
                                            onChange={() => {
                                                setNewBy(value);
                                                setAliases(false);
                                            }}
                                        />
                                        <span>
                                            {label}
                                            {!aliases && newBy === value && value === 'gymnast' && <span className="ls-fine">Teams pick who they’d drop, then spin, and they have to keep who they spin. Each team gets {perSpin(usesWaivers)}.</span>}
                                            {!aliases && newBy === value && value === 'school' && <span className="ls-fine">If nobody from there is left, teams can add anyone.</span>}
                                        </span>
                                    </label>
                                ))}
                                <label className="ls-check ls-check--one">
                                    <input type="radio" name="trade-wheel" checked={aliases} onChange={() => setAliases(true)} />
                                    <span>
                                        Pick an alias (the gymnast is a surprise)
                                        {aliases && (
                                            <span className="ls-fine">
                                                An alias is a name (e.g. Pokemon) that stands for a gymnast. Teams find out who she is when the trade goes through.{' '}
                                                {hostPlays ? 'The site matches aliases to gymnasts at random.' : 'You match aliases to gymnasts, so you can’t have a team.'}
                                            </span>
                                        )}
                                    </span>
                                </label>
                                {Boolean(patch.alias_mode) && (seasonStarted || league.poolLimit) && (
                                    <p className="ls-warn">
                                        {league.poolLimit && `This removes your draft pool limit (${poolLabel(league.poolLimit)}). `}
                                        {seasonStarted && 'Trades waiting for a new gymnast are canceled. Teams can’t add anyone new until you add aliases.'}
                                    </p>
                                )}
                                {aliases && (
                                    <div className="ls-under">
                                        {league.aliasMode && aliasesLeft !== null && <span className="ls-fine">{aliasesLeft === 0 ? 'Teams can’t add anyone new until you add aliases.' : `${aliasesLeft === 1 ? '1 alias' : `${aliasesLeft} aliases`} left for trades`}</span>}
                                        <Button variant="secondary" disabled={busy || (dirty && !canSave)} onClick={() => (dirty ? save(onAliases) : onAliases())}>
                                            {dirty ? 'Save and add aliases' : 'Add aliases'}
                                        </Button>
                                    </div>
                                )}
                                {patch.alias_mode === '' && (
                                    <p className="ls-warn">Undrafted gymnasts go by their own names again, and trades for an alias are canceled.{league.aliasMode === 'host' && ' Who you matched to each alias is erased.'}</p>
                                )}
                                {Boolean(patch.trade_wheel) && patch.alias_mode === undefined && seasonStarted && <p className="ls-warn">Trades that are waiting now are canceled, because nobody spun for them.</p>}
                            </div>
                        )}
                        {usesWaivers ? (
                            <>
                                <label className="ls-field">
                                    <span className="ls-label">Waivers run</span>
                                    <Dropdown options={waiverDays.map((value) => ({ value, label: waiverDayLabel(value) }))} value={waiverDay} onChange={setWaiverDay} />
                                </label>
                                {!waiversStarted && (
                                    <label className="ls-field">
                                        <span className="ls-label">Waivers start in</span>
                                        <Dropdown options={waiverStartOptions(waiverDay, firstStart, season.lastWeek, season.season)} value={waiverStart} onChange={setWaiverStart} />
                                    </label>
                                )}
                                <label className="ls-field">
                                    <span className="ls-label">Who goes first each week</span>
                                    <Dropdown options={WAIVER_FIRST_OPTIONS} value={goesFirst} onChange={setGoesFirst} />
                                    <span className="ls-fine">{waiverFirst(goesFirst).how}</span>
                                    {waiversStarted && goesFirst !== league.waiverFirst && goesFirst !== 'standings' && <span className="ls-fine">Weeks count from the first waivers in Week {league.waiverStartWeek}, so the next ones may not start with that team.</span>}
                                </label>
                                <label className="ls-field">
                                    <span className="ls-label">Order from round to round</span>
                                    <Dropdown options={WAIVER_PRIORITY_OPTIONS} value={priority} onChange={setPriority} />
                                    <span className="ls-fine">Each time waivers run, every team gets one trade per round. This sets the order of the later rounds.</span>
                                </label>
                            </>
                        ) : tradeMode === 'none' || placeholders || aliases || (canSpin ? newBy !== 'none' : league.draftWheel && !league.roundThemes) ? null : (
                            <label className="ls-check">
                                <input type="checkbox" checked={lateAdds} onChange={(e) => setLateAdds(e.target.checked)} />
                                Let teams fill open roster spots from the draft pool after Week 1 locks
                            </label>
                        )}
                        {league.tradeMode === 'waiver' && !usesWaivers && (
                            <p className="ls-warn">If you turn off the waiver wire, everyone’s trade list is cleared.</p>
                        )}
                        {!takesRequests && tradeRequestsOpen(league) && (
                            <p className="ls-warn">Trade requests you haven't answered are canceled.</p>
                        )}
                        {tradeMode !== 'none' && format.format === 'duel' && (
                            <label className="ls-check">
                                <input type="checkbox" checked={partnerSwaps} onChange={(e) => setPartnerSwapsOn(e.target.checked)} />
                                Let partners swap one gymnast for another, once a week. They both have to say yes.
                            </label>
                        )}
                        <TextField label="House rules (optional, shown on League info)" value={rules} onChange={setRules} multiline rows={3} />
                        <p className="ls-fine">
                            {tradeMode === 'waiver'
                                ? 'You can also move gymnasts yourself, from the Host tab in Trades.'
                                : tradeMode === 'both'
                                ? 'Approve or decline trade requests on the Host tab in Trades. An approved swap happens right away, before any waiver wire trade for the same gymnast.'
                                : tradeMode === 'none'
                                ? `${noTradesLockText(league.draftStyle, placeholders)}. You can still move a gymnast yourself, to fix a mistake, from the Host tab in Trades.`
                                : 'Teams ask you for swaps with the draft pool. Approve or decline them on the Host tab in Trades.'}
                        </p>
                    </div>
                )}

                {section === 'order' && (
                    <div className="ls-section">
                        {canSetDraftTime && (
                            <div className="ls-field">
                                {league.slowDraft && league.maxTeams ? (
                                    <SlowStartChoice label="Slow draft starts" whenFull={whenFull} onChange={setWhenFull}>
                                        <DateTimePicker label="Your time" value={draftAt} onChange={setDraftAt} latest={draftDeadline} />
                                    </SlowStartChoice>
                                ) : <DateTimePicker label={league.slowDraft ? 'Slow draft starts' : league.draftStyle === 'live' ? 'Live draft time' : 'Autodraft time'} value={draftAt} onChange={setDraftAt} latest={draftDeadline} />}
                                <p className={`cl-deadline${draftTooLate || draftInPast ? ' cl-deadline--error' : ''}`} role={draftTooLate || draftInPast ? 'alert' : undefined}>
                                    {draftInPast ? 'Pick a time that hasn\u2019t passed. ' : draftTooLate ? 'Too late. ' : ''}The draft has to be {league.slowDraft ? 'done ' : ''}by {formatLock(draftDeadline)}.
                                </p>
                            </div>
                        )}
                        {savedSheet !== null && (
                            <TextField
                                label="Link to your Google Sheet (optional)"
                                value={sheetLink}
                                onChange={setSheetLink}
                                placeholder="https://docs.google.com/spreadsheets/..."
                                error={sheetError ?? undefined}
                                helperText="Only people in your league see it, on League info and in your private Discord channel."
                            />
                        )}
                        {canFillSpots && (
                            <div className="ls-field">
                                <label className="ls-check">
                                    <input type="checkbox" checked={placeholders} onChange={(e) => setPlaceholders(e.target.checked)} />
                                    Our draft is finished. Fill open spots with placeholders and lock rosters
                                </label>
                                {placeholders && (
                                    <>
                                        <p className="ls-fine">
                                            For picks who aren’t on a college roster. Placeholders can’t go in lineups. If one of those picks makes a team later, add her from the Host tab in Trades and she takes a placeholder’s spot. You can turn this off until Week 1 locks.
                                        </p>
                                        {shortTeams.length > 0 && (
                                            <p className="ls-fine">
                                                Placeholders: {shortTeams.map((t) => `${t.name} ${rosterSize - t.has}`).join(', ')}.
                                            </p>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                        {canSpinThemes && (
                            <MoreOptions title="How players pick" current={[own ? 'Spin for a theme' : league.draftWheel ? WHEEL_SHORT[league.draftWheel].replace(' a wheel', '') : 'Anyone', themesSpun && !own && 'theme wheel'].filter(Boolean).join(', ')}>
                                <ThemeWheelField value={themeWheel} onChange={setThemeWheel} blocked={Boolean(league.draftWheel)} />
                                <p className="ls-fine">{themesSpun && savedWheel === 'none' && 'Choose which themes go on the wheel in A theme for each round, below. '}{own ? 'To spin for a school or a gymnast instead, choose No theme wheel and save. Then change Picking on the Draft page.' : 'To spin for a school or a gymnast, close League settings and change Picking on the Draft page.'}</p>
                            </MoreOptions>
                        )}
                        {canLimitPool && !(aliases && league.draftStyle === 'previously_drafted') ? (
                            <PoolLimitField byDivision={Boolean(league.draftWheel) || own} onOpen={() => setLimiting(true)} value={poolLimit} onChange={setPoolLimit} everyone={everyone} check={poolCheck} note={`You can change it until ${league.draftStyle !== 'previously_drafted' ? 'the draft starts' : 'Week 1 locks'}.`} onPending={setPasting} aliases={canSetDraftTime ? { blocked: (league.draftWheel || themesSpun) && 'Doesn’t work with a wheel', on: aliases, set: setAliases, more: hostPlays ? 'The site matches them to gymnasts at random, so nobody knows until the draft ends. Save, then add them on the Draft tab.' : 'You match them to gymnasts, so you can’t have a team. Save, then add them on the Draft tab.' } : undefined} each={canTheme ? { on: oneEach, blocked: league.draftWheel ? NOT_WITH_WHEEL : byTheme ? NOT_WITH_THEMES : null, alert: themeBad ? 'Not picked yet' : undefined, set: (on) => setThemeWay(on ? 'each' : 'none'), more: <KindPicker value={kinds} onChange={setKinds} rosterSize={rosterSize} problem={kindProblem} teams={kindTeams !== null && kindTeams < 50 ? kindTeams : null} /> } : undefined}>
                                {canTheme && (
                                    <DraftThemesField wheel={league.draftWheel} value={themeWay} onChange={setThemeWay} spun={themesSpun && (themeError ? <></> : <p className="ls-fine">These go on the wheel. To pick each round’s theme yourself, turn the wheel off in How players pick.</p>)} alert={themeError ? (themed ? 'Nobody fits a theme' : 'Not picked yet') : undefined}>
                                        {themeError && <p className="ls-warn">{themeError}</p>}
                                        <RoundThemes value={rounds} onChange={setRounds} size={rosterSize} teams={Math.max(teams.length, 1)} wheel={league.draftWheel} spun={themesSpun} own={own} pool={poolNow} facts={facts} />
                                    </DraftThemesField>
                                )}
                            </PoolLimitField>
                        ) : (
                            league.poolLimit && !aliases && <p className="ls-fine">Draft pool: {poolLabel(league.poolLimit)}. This can’t change after the draft.</p>
                        )}
                        {canSetDraftTime && !aliases && <HardModeField value={hardMode} onChange={setHardMode} />}
                        {canPostPicks && <PostPicksField value={postPicks} onChange={setPostPicks} />}
                        {canRandomize && (
                            <div className="ls-field">
                                <span className="ls-label">Draft order</span>
                                <SegmentedToggle
                                    size="sm"
                                    value={randomOrder ? 'random' : 'set'}
                                    onChange={(v) => setRandomOrder(v === 'random')}
                                    options={[
                                        { value: 'random', label: 'Random' },
                                        { value: 'set', label: 'Set it myself' }
                                    ]}
                                />
                            </div>
                        )}
                        <p className="ls-fine">
                            {randomOrder
                                ? `The site draws the team order when ${league.slowDraft ? 'the draft starts' : league.draftStyle === 'live' ? 'you start the draft' : 'the draft runs'}.`
                                : canRandomize
                                ? 'The first team here picks first.'
                                : !usesWaivers
                                ? 'Draft order.'
                                : goesFirst === 'standings'
                                ? 'Draft order. Waivers follow the standings, and this only breaks ties: the lower team here goes first.'
                                : 'Draft order. Waivers start from the bottom of this list.'}
                        </p>
                        {!randomOrder && <ol className="ls-order">
                            {order.map((t, i) => (
                                <li key={t.memberId}>
                                    <span className="ls-order__n">{i + 1}</span>
                                    <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                    <span className="ls-order__name dotted">
                                        <span>{t.teamName}</span>
                                        <span className="ls-fine">{t.ownerName}</span>
                                    </span>
                                    <button type="button" aria-label={`Move ${t.teamName} up`} disabled={i === 0} onClick={() => moveTeam(i, -1)}>
                                        ↑
                                    </button>
                                    <button type="button" aria-label={`Move ${t.teamName} down`} disabled={i === order.length - 1} onClick={() => moveTeam(i, 1)}>
                                        ↓
                                    </button>
                                </li>
                            ))}
                        </ol>}
                    </div>
                )}
                {section !== 'order' && themeBad && <p className="ls-warn">{kindProblem ?? 'Pick what every team needs.'} It’s under Draft, in Limits.</p>}
                {section !== 'order' && !poolCheck.ok && poolCheck.text && <p className="ls-warn">{poolCheck.text} Change the team size, or the draft pool under Draft.</p>}
                {section !== 'order' && themeError && <p className="ls-warn">{themeError} It’s under Draft, in A theme for each round.</p>}
                {formatError && <p className="ls-warn">{section === 'format' ? formatError : `${formatError} It’s under Format.`}</p>}
                {/* Below a long list on phones, so bring it into view. */}
                {error && <p className="tr-error" role="alert" ref={showError}>{error}</p>}
            </div>
        </Dialog>
    );
}
