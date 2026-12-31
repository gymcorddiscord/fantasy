import type { ReactNode } from 'react';
import { Dropdown, SegmentedToggle } from 'gymcord-design-system';
import { AVERAGES_SEASON, type DraftOrder } from '../lib/api';
import { poolLabel, type PoolLimit } from '../lib/draftPool';
import { DraftState, shuffled, teamForPick } from '../lib/liveDraft';
import type { DraftControls, SettingsPatch } from '../lib/useSharedDraft';
import { DRAFT_ORDER_OPTIONS } from '../pages/CreateLeague';
import { HOST_PICKS, WHEEL_PICKS } from '../lib/roundThemes';
import { RotatingOnly } from './DraftThemesField';
import { turnShort } from '../lib/slowDraft';
import { DraftIcon } from './DraftIcons';
import { PickTimeToggle } from './PickTimeToggle';
import { SlowTimeField, type SlowTime } from './SlowDraftWaiting';
import { LEAVE_OUT, OWN_THEME, OWN_THEME_SHORT, WHEEL_OPTIONS, WHEEL_RULE, WHEEL_SHORT, type Wheel } from '../lib/wheel';
import { Switch } from './Switch';
import { TeamBadge } from './TeamBadge';

/** The two cards shown before a live draft starts, on the Draft tab and in practice: who's here, and the rules. */

export function DraftPlayers({ draft, myTeamId, isHost, withWhom, drawn, open = 0 }: {
    draft: DraftControls;
    myTeamId: number;
    isHost: boolean;
    /** Each team's partner or side, once it has one. */
    withWhom: Map<number, string | null>;
    /** What a team without one gets at the start: "a partner" or "a side". Null when there is nothing to get. */
    drawn: string | null;
    /** Spots nobody has taken yet. */
    open?: number;
}) {
    const { s, practice, here } = draft;
    const onSettings = (patch: SettingsPatch) => draft.settings(patch);
    function move(i: number, dir: -1 | 1) {
        const next = [...s.teams];
        [next[i], next[i + dir]] = [next[i + dir], next[i]];
        onSettings({ teams: next });
    }
    // Nobody has to be here for a slow draft, so it doesn't say who is.
    const isHere = (id: number) => s.slow || id === myTeamId || Boolean(here?.has(id));
    const missing = drawn && s.teams.some((t) => !withWhom.get(t.id));
    return (
        <section className="tr-card lw-who">
            <div className="tr-card__head">
                <h2>
                    {practice ? 'Teams' : 'Players'}
                </h2>
                {isHost && !s.random && (
                    <button type="button" className="tr-text-btn ld-quiet" onClick={() => onSettings({ teams: shuffled(s.teams) })}>
                        Shuffle
                    </button>
                )}
            </div>
            {/* In order once there is one. Until then, whoever is here comes first. */}
            <ol className={s.random ? 'lw-players' : 'ls-order'}>
                {(s.random ? [...s.teams].sort((x, y) => Number(isHere(y.id)) - Number(isHere(x.id))) : s.teams).map((t, i) => (
                    <li key={t.id} className={practice || isHere(t.id) ? undefined : 'lw-away'}>
                        {!s.random && <span className="ls-order__n">{i + 1}</span>}
                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                        <span className="ls-order__name">
                            {t.id === myTeamId ? 'You' : t.name}
                            {withWhom.get(t.id) && <small className="ld-with">{withWhom.get(t.id)}</small>}
                        </span>
                        {!practice && !s.slow && isHere(t.id) && (
                            <span className="lw-here" title="Here">
                                <DraftIcon name="check" />
                                <span className="sr-only">Here</span>
                            </span>
                        )}
                        {isHost && !s.random && (
                            <>
                                <button type="button" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                                    ↑
                                </button>
                                <button type="button" aria-label={`Move ${t.name} down`} disabled={i === s.teams.length - 1} onClick={() => move(i, 1)}>
                                    ↓
                                </button>
                            </>
                        )}
                    </li>
                ))}
            </ol>
            {open > 0 && <p className="tr-fine">{open === 1 ? '1 spot is' : `${open} spots are`} still open.</p>}
            {missing && (!myTeamId || withWhom.get(myTeamId)) && <p className="tr-fine">Anyone without {drawn} gets one at random when the draft starts.</p>}
        </section>    );
}

export function DraftRules({ draft, myTeamId, isHost, slowTime, noWheel, poolLimit, children }: { draft: DraftControls; myTeamId: number; isHost: boolean; /** Slow drafts: the time is worked out, not set. */ slowTime?: SlowTime | null; /** For aliases and one of each on every team, which can't go with a wheel. */ noWheel?: boolean; /** The league's draft pool, to say what's on the wheel. */ poolLimit?: PoolLimit; children?: ReactNode }) {
    const { s } = draft;
    const onSettings = (patch: SettingsPatch) => draft.settings(patch);
    return (
        <section className="tr-card lw-rules">
            <h2>Draft rules</h2>
            {isHost ? (
                <>
                    {/* Older databases don't have wheels yet, and then the page doesn't know. */}
                    {s.themesOwn ? (
                        <div className="ls-field">
                            <span className="ls-label">Picking</span>
                            <p className="tr-fine">{OWN_THEME.label}. {'Every team gets each theme once, in its own random order.'}{!draft.practice && ' Change it in League settings, under Draft.'}</p>
                        </div>
                    ) : s.wheel !== undefined && !noWheel && (
                        <div className="ls-field">
                            <span className="ls-label">Picking</span>
                            <Dropdown options={WHEEL_OPTIONS.map((o) => (o.value === 'none' ? o : { ...o, label: WHEEL_SHORT[o.value] }))} value={s.wheel ?? 'none'} onChange={(v) => onSettings(v === 'none' ? { wheel: null } : { wheel: v as Wheel })} />
                            {s.wheel && <p className="tr-fine">{WHEEL_RULE[s.wheel]}</p>}
                            {poolLimit !== undefined && (s.wheel || poolLimit) && <p className="tr-fine">Draft pool: {poolLabel(poolLimit)}. You can change it in League settings.</p>}
                            {s.wheel === 'gymnast' && s.readyOnly !== undefined && (
                                <Switch on={s.readyOnly} onChange={(readyOnly) => onSettings({ wheel: s.wheel, readyOnly })}>
                                    {LEAVE_OUT}
                                </Switch>
                            )}
                            {s.wheel === 'gymnast' && s.readyOnly === false && <p className="tr-fine">Gymnasts out for the season stay off the wheel unless nobody else is left.</p>}
                        </div>
                    )}
                    {s.themes && !s.themesOwn && (
                        <div className="ls-field">
                            <span className="ls-label">Theme rounds</span>
                            <p className="tr-fine">{s.themesSpun ? `${WHEEL_PICKS}.` : `${HOST_PICKS}.`}{!draft.practice && ' Change them in League settings, under Draft.'}</p>
                        </div>
                    )}
                    <div className="ls-field">
                        <span className="ls-label">Team order</span>
                        <SegmentedToggle
                            size="sm"
                            value={s.random ? 'random' : 'set'}
                            onChange={(v: 'random' | 'set') => onSettings(v === 'random' ? { random: true } : { random: false, teams: s.teams })}
                            options={[
                                { value: 'random', label: 'Random' },
                                { value: 'set', label: 'Set it myself' }
                            ]}
                        />
                        {s.random && <p className="tr-fine">{slowTime ? 'Drawn when the draft starts.' : 'Drawn when you start the draft.'}</p>}
                    </div>
                    <div className="ls-field">
                        <span className="ls-label">Turn order</span>
                        {s.themes && s.themesSpun ? <RotatingOnly /> : <Dropdown options={DRAFT_ORDER_OPTIONS} value={s.order} onChange={(v) => onSettings({ order: v as DraftOrder })} />}
                    </div>
                    {!s.random && <Rounds s={s} myTeamId={myTeamId} />}
                    {slowTime ? (
                        <SlowTimeField s={s} time={slowTime} onChange={draft.setTurnTime && ((seconds) => void draft.setTurnTime?.(seconds))} />
                    ) : (
                        <div className="ls-field">
                            <span className="ls-label">Time for each pick</span>
                            <PickTimeToggle seconds={s.seconds} onChange={(seconds) => onSettings({ seconds })} />
                        </div>
                    )}
                </>
            ) : (
                <>
                    <dl>
                        {s.wheel && (
                            <div>
                                <dt>Picking</dt>
                                <dd>{WHEEL_SHORT[s.wheel]}</dd>
                            </div>
                        )}
                        {s.themesOwn && (
                            <div>
                                <dt>Picking</dt>
                                <dd>{OWN_THEME_SHORT}</dd>
                            </div>
                        )}
                        {s.themes && !s.themesOwn && (
                            <div>
                                <dt>Theme rounds</dt>
                                <dd>
                                    {s.themesSpun ? WHEEL_PICKS : HOST_PICKS}
                                </dd>
                            </div>
                        )}
                        {s.wheel === 'gymnast' && s.readyOnly && (
                            <div>
                                <dt>Left out</dt>
                                <dd>Injured gymnasts and anyone who sat out {AVERAGES_SEASON}</dd>
                            </div>
                        )}
                        <div>
                            <dt>Team order</dt>
                            <dd>{s.random ? 'Random' : 'Set by your league host'}</dd>
                        </div>
                        <div>
                            <dt>Turn order</dt>
                            <dd>{DRAFT_ORDER_OPTIONS.find((o) => o.value === s.order)?.label}</dd>
                        </div>
                        <div>
                            <dt>Time for each pick</dt>
                            <dd>{slowTime ? `No more than ${turnShort(slowTime.seconds)}` : `${s.seconds} seconds`}</dd>
                        </div>
                        <div>
                            <dt>Rounds</dt>
                            <dd>{s.rounds}</dd>
                        </div>
                    </dl>
                    {!s.random && <Rounds s={s} myTeamId={myTeamId} />}
                </>
            )}
            {children}
        </section>    );
}

/** The first three rounds as team colors, so the turn order can be seen instead of explained. */
function Rounds({ s, myTeamId }: { s: DraftState; myTeamId: number }) {
    return (
        <div className="ld-rounds">
            {[0, 1, 2].filter((r) => r < s.rounds).map((r) => (
                <div key={r} className="ld-rounds__row">
                    <span className="ls-label">Round {r + 1}</span>
                    <ol>
                        {s.teams.map((_, i) => {
                            const t = teamForPick(s, r * s.teams.length + i);
                            return (
                                <li key={t.id} className={t.id === myTeamId ? 'ld-rounds--you' : ''} title={t.name}>
                                    <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                    <span className="sr-only">{t.name}</span>
                                </li>
                            );
                        })}
                    </ol>
                </div>
            ))}
        </div>
    );
}
