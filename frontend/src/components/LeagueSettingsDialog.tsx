import { waiverDayLabel } from '../lib/trades';
import { useEffect, useMemo, useState } from 'react';
import { Button, DateTimePicker, Dialog, Dropdown, SegmentedToggle, TextField } from 'gymcord-design-system';
import { autodraftDeadline, formatLock } from '../lib/season';
import { isPreDraft } from '../lib/predraft';
import { League, LeagueIcon, TradeMode, WaiverPriority } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useSeason } from '../lib/SeasonContext';
import { LeagueTeam } from '../lib/standings';
import { LEAGUE_ICON_OPTIONS, WAIVER_DAY_OPTIONS, WAIVER_PRIORITY_OPTIONS } from '../pages/CreateLeague';
import { TeamBadge } from './TeamBadge';
import { tradeErrorMessage } from '../lib/trades';

type Section = 'basics' | 'scoring' | 'trades' | 'order';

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
export function LeagueSettingsDialog({
    league,
    teams,
    maxRoster,
    onClose,
    onSaved
}: {
    league: League;
    teams: LeagueTeam[];
    maxRoster: number;
    onClose: () => void;
    onSaved: () => void;
}) {
    const season = useSeason();
    const [section, setSection] = useState<Section>('basics');
    const [name, setName] = useState(league.name);
    const [icon, setIcon] = useState<LeagueIcon>(league.leagueIcon);
    const [rosterSize, setRosterSize] = useState(league.rosterSize);
    const [up, setUp] = useState(league.upCount);
    const [count, setCount] = useState(league.countScore);
    const [tradeMode, setTradeMode] = useState<TradeMode>(league.tradeMode);
    const [waiverDay, setWaiverDay] = useState(league.waiverProcessDay ?? 'wed_2359');
    const [priority, setPriority] = useState<WaiverPriority>(league.waiverPriority ?? 'reverse_snake');
    const [lateAdds, setLateAdds] = useState(league.lateRosterAdds);
    const [injuryTrades, setInjuryTrades] = useState(league.manualInjuryTrades);
    const [rules, setRules] = useState(league.otherTradeRules ?? '');
    const [order, setOrder] = useState<LeagueTeam[]>(teams);
    const [orderDirty, setOrderDirty] = useState(false);
    const canSetDraftTime = isPreDraft(league);
    const [draftAt, setDraftAt] = useState<Date>(() => (league.autodraftStartAt ? new Date(league.autodraftStartAt) : autodraftDeadline()));
    const draftDeadline = autodraftDeadline();
    const draftTimeChangedRaw = () => draftAt.getTime() !== (league.autodraftStartAt ? new Date(league.autodraftStartAt).getTime() : NaN);
    const draftTooLate = canSetDraftTime && draftTimeChangedRaw() && draftAt.getTime() > draftDeadline.getTime();
    const draftInPast = canSetDraftTime && draftTimeChangedRaw() && draftAt.getTime() <= season.now.getTime();
    const draftTimeChanged = canSetDraftTime && draftAt.getTime() !== (league.autodraftStartAt ? new Date(league.autodraftStartAt).getTime() : NaN);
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
        if (tradeMode !== league.tradeMode) p.trade_mode = tradeMode;
        if (tradeMode === 'waiver' && waiverDay !== league.waiverProcessDay) p.waiver_process_day = waiverDay;
        if (tradeMode === 'waiver' && priority !== league.waiverPriority) p.waiver_priority = priority;
        if (lateAdds !== league.lateRosterAdds) p.late_roster_adds = lateAdds;
        if (injuryTrades !== league.manualInjuryTrades) p.manual_injury_trades = injuryTrades;
        if (rules.trim() !== (league.otherTradeRules ?? '')) p.other_trade_rules = rules.trim();
        if (draftTimeChanged) p.autodraft_start_at = draftAt.toISOString();
        return p;
    }, [name, icon, rosterSize, up, count, tradeMode, waiverDay, priority, lateAdds, injuryTrades, rules, league, draftTimeChanged, draftAt]);

    const dirty = Object.keys(patch).length > 0 || orderDirty;

    function moveTeam(i: number, dir: -1 | 1) {
        const j = i + dir;
        if (j < 0 || j >= order.length) return;
        const next = [...order];
        [next[i], next[j]] = [next[j], next[i]];
        setOrder(next);
        setOrderDirty(true);
    }

    async function save() {
        setBusy(true);
        setError(null);
        try {
            if (Object.keys(patch).length > 0) {
                const { error: e } = await supabase.rpc('update_league_settings', { p_league: league.id, p_patch: patch });
                if (e) throw e;
            }
            if (orderDirty) {
                const { error: e } = await supabase.rpc('set_draft_order', { p_league: league.id, p_member_ids: order.map((t) => t.memberId) });
                if (e) throw e;
            }
            onSaved();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    return (
        <Dialog
            open
            size="lg"
            onClose={onClose}
            title="League settings"
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={!dirty || busy || name.trim().length < 2 || (draftTimeChanged && (draftTooLate || draftInPast))} onClick={save}>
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
                        { value: 'scoring' as Section, label: 'Scoring' },
                        { value: 'trades' as Section, label: 'Trades' },
                        { value: 'order' as Section, label: canSetDraftTime ? 'Draft' : 'Order' }
                    ]}
                />

                {section === 'basics' && (
                    <div className="ls-section">
                        <TextField label="League name" value={name} onChange={setName} />
                        <span className="ls-label">Icon</span>
                        <div className="ls-icons" role="radiogroup" aria-label="League icon">
                            {LEAGUE_ICON_OPTIONS.map((o) => (
                                <button
                                    key={o.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={icon === o.value}
                                    aria-label={o.label}
                                    title={o.label}
                                    className={`ls-icon${icon === o.value ? ' ls-icon--on' : ''}`}
                                    onClick={() => setIcon(o.value)}
                                >
                                    {o.icon}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {section === 'scoring' && (
                    <div className="ls-section">
                        <div className="ls-steppers">
                            <Stepper
                                label="Roster"
                                value={rosterSize}
                                min={Math.max(5, maxRoster)}
                                max={50}
                                onChange={setRosterSize}
                                hint={maxRoster > 5 ? `Can't go below ${maxRoster}, the biggest roster now` : undefined}
                            />
                            <Stepper label="Up" value={up} min={1} max={rosterSize} onChange={setUp} hint="per event, each week" />
                            <Stepper label="Count" value={count} min={1} max={up} onChange={setCount} hint="best scores per event" />
                        </div>
                        <p className="ls-preview">
                            <strong>
                                {rosterSize}g / {up}u / {count}c
                            </strong>{' '}
                            · each week a team puts up to {up} gymnasts on each event and its best {count} scores per event count.
                        </p>
                        {scoringChanged && seasonStarted && (
                            <p className="ls-warn">
                                New UP and COUNT start with Week {season.week}. Weeks that already locked keep the old rules.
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
                        <SegmentedToggle
                            size="sm"
                            value={tradeMode}
                            onChange={setTradeMode}
                            options={[
                                { value: 'waiver' as TradeMode, label: 'Waiver wire' },
                                { value: 'no_trades' as TradeMode, label: 'Host-approved trades' }
                            ]}
                        />
                        {tradeMode === 'waiver' ? (
                            <>
                                <label className="ls-field">
                                    <span className="ls-label">Waivers run</span>
                                    <Dropdown options={WAIVER_DAY_OPTIONS.map((o) => ({ ...o, label: waiverDayLabel(o.value) }))} value={waiverDay} onChange={setWaiverDay} />
                                </label>
                                <label className="ls-field">
                                    <span className="ls-label">Waiver order</span>
                                    <Dropdown options={WAIVER_PRIORITY_OPTIONS} value={priority} onChange={setPriority} />
                                </label>
                                <label className="ls-check">
                                    <input type="checkbox" checked={injuryTrades} onChange={(e) => setInjuryTrades(e.target.checked)} />
                                    Let teams request trades with the draft pool for injuries or roster removals, outside of waivers (you approve each one)
                                </label>
                            </>
                        ) : (
                            <label className="ls-check">
                                <input type="checkbox" checked={lateAdds} onChange={(e) => setLateAdds(e.target.checked)} />
                                Let teams add gymnasts from the draft pool to fill open roster spots after Week 1 locks
                            </label>
                        )}
                        {league.tradeMode === 'waiver' && tradeMode !== 'waiver' && (
                            <p className="ls-warn">Turning off the waiver wire cancels every pending claim.</p>
                        )}
                        <TextField label="Extra house rules (optional)" value={rules} onChange={setRules} multiline rows={3} />
                        <p className="ls-fine">
                            {tradeMode === 'waiver'
                                ? 'You can always make roster moves yourself from the League host tab on Trades.'
                                : 'Teams can send you trade requests with the draft pool; you approve or decline each one on the League host tab.'}
                        </p>
                    </div>
                )}

                {section === 'order' && (
                    <div className="ls-section">
                        {canSetDraftTime && (
                            <div className="ls-field">
                                <DateTimePicker label="Autodraft time" value={draftAt} onChange={setDraftAt} />
                                <p className={`cl-deadline${draftTooLate || draftInPast ? ' cl-deadline--error' : ''}`} role={draftTooLate || draftInPast ? 'alert' : undefined}>
                                    {draftInPast ? 'Pick a time that hasn\u2019t passed. ' : draftTooLate ? 'Too late. ' : ''}The autodraft has to run by {formatLock(draftDeadline)}.
                                </p>
                            </div>
                        )}
                        <p className="ls-fine">
                            Draft order. Waivers run in reverse: the last team here claims first. Autodraft leagues pick in this order.
                        </p>
                        <ol className="ls-order">
                            {order.map((t, i) => (
                                <li key={t.memberId}>
                                    <span className="ls-order__n">{i + 1}</span>
                                    <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                    <span className="ls-order__name">
                                        {t.teamName}
                                        <span className="ls-fine"> · {t.ownerName}</span>
                                    </span>
                                    <button type="button" aria-label={`Move ${t.teamName} up`} disabled={i === 0} onClick={() => moveTeam(i, -1)}>
                                        ↑
                                    </button>
                                    <button type="button" aria-label={`Move ${t.teamName} down`} disabled={i === order.length - 1} onClick={() => moveTeam(i, 1)}>
                                        ↓
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}
                {error && <p className="tr-error">{error}</p>}
            </div>
        </Dialog>
    );
}
