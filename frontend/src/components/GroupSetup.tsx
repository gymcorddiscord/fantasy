import { useState } from 'react';
import { Button, CheckIcon, LinkSimpleIcon } from 'gymcord-design-system';
import { League } from '../lib/api';
import { answerPartner, askPartner, GroupInfo, leagueGroups, leavePartner, partnerLink, pickSide, sideLabels, unevenText } from '../lib/groups';
import { LeagueTeam } from '../lib/standings';
import { copyText } from '../lib/clipboard';
import { isPreDraft } from '../lib/predraft';
import { markTipSeen, Tip, tipSeen } from '../lib/seenTips';
import { useSeason } from '../lib/SeasonContext';
import { tradeErrorMessage } from '../lib/trades';
import { ThinCloseIcon } from './RowIcons';
import { TeamBadge } from './TeamBadge';
import '../styles/groups.css';

export const TeamWho = ({ team: t }: { team: LeagueTeam }) => (
    <>
        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
        <span className="gr-who">
            <span className="gr-who__name">{t.teamName}</span>
            <span className="gr-who__sub">{t.ownerName}</span>
        </span>
    </>
);

/** How many teams one side can have. */
export const perSide = (league: Pick<League, 'maxTeams'>) => Math.floor((league.maxTeams ?? 50) / 2);

/** The two sides of a Versus league: who's on them and how many spots are left. */
export function SidePicker({ league, teams, value, onChange }: { league: League; teams: LeagueTeam[]; value: number | null; onChange: (side: number) => void }) {
    const sides: GroupInfo[] = leagueGroups(league, teams).groups;
    return (
        <div className="gs-sides" role="radiogroup" aria-label="Your side">
            {sides.map((s) => {
                const on = teams.filter((t) => t.group === s.id);
                const left = Math.max(0, perSide(league) - on.length);
                return (
                    <button key={s.id} type="button" role="radio" aria-checked={value === s.id} disabled={left === 0} className="gs-side" onClick={() => onChange(s.id)}>
                        <span className="gs-side__name">
                            <TeamBadge color1={s.color1} color2={s.color2} size="sm" />
                            {s.name}
                            {value === s.id && (
                                <i>
                                    <CheckIcon size={12} />
                                </i>
                            )}
                        </span>
                        <span className="gs-side__left">{left === 0 ? 'Full' : league.maxTeams ? `${left} ${left === 1 ? 'spot' : 'spots'} left` : `${on.length} ${on.length === 1 ? 'player' : 'players'}`}</span>
                        <span className="gs-side__who">{on.length ? on.map((t) => t.ownerName).join(', ') : 'Nobody yet'}</span>
                    </button>
                );
            })}
        </div>
    );
}

/** Everyone in a Duel league who has no partner yet. `later` adds the choice to skip it. */
export function PartnerPicker({ teams, value, onChange, later = false }: { teams: LeagueTeam[]; value: number | null; onChange: (memberId: number | null) => void; later?: boolean }) {
    return (
        <div className="gr-open gs-open" role="radiogroup" aria-label="Your partner">
            {teams.map((t) => (
                <button key={t.memberId} type="button" role="radio" aria-checked={value === t.memberId} onClick={() => onChange(t.memberId)}>
                    <TeamWho team={t} />
                </button>
            ))}
            {later && (
                <button type="button" role="radio" aria-checked={value === null} onClick={() => onChange(null)}>
                    <span className="gr-who">
                        <span className="gr-who__name">I’ll pick later</span>
                        <span className="gr-who__sub">If your partner hasn’t joined yet, you can send them a link next</span>
                    </span>
                </button>
            )}
        </div>
    );
}

/** Whether to show someone their side or partner on the league page: until it's settled, or until Week 1 locks for a draft held elsewhere. */
export function showGroupCard(league: League, me: LeagueTeam | undefined, preseason: boolean) {
    return Boolean(me && league.format !== 'solo' && preseason && (isPreDraft(league) || league.draftStyle === 'previously_drafted' || me.group === null));
}

/** Your side or your partner: pick, ask, answer or change. */
export function GroupCard({ league, teams, memberId, onChanged }: { league: League; teams: LeagueTeam[]; memberId: number; onChanged: () => Promise<unknown> }) {
    const season = useSeason();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [closed, setClosed] = useState<Tip | null>(null);
    const me = teams.find((t) => t.memberId === memberId);
    if (!me || !showGroupCard(league, me, season.phase === 'preseason')) return null;
    const mine = leagueGroups(league, teams).of[memberId] ?? null;
    const drafted = league.draftStyle !== 'previously_drafted' && !isPreDraft(league);
    const canChange = league.placedBy === 'players' && (mine === null || !drafted);
    // Once there's nothing left to choose, it can be closed for good. A new partner or side brings it back.
    const partner = league.format === 'duel' ? teams.find((t) => t.group === mine && t.memberId !== memberId) : undefined;
    const settled = mine !== null && !canChange && (league.format === 'versus' || partner !== undefined);
    const tip: Tip | null = settled ? `group-card:${memberId}-${partner?.memberId ?? mine}` : null;
    if (tip && (closed === tip || tipSeen(tip))) return null;
    const settledBy = drafted || league.draftStyle === 'previously_drafted' ? 'Week 1 locks' : 'the draft starts';

    async function run(change: () => Promise<unknown>) {
        setBusy(true);
        setError(null);
        try {
            await change();
        } catch (e) {
            setError(tradeErrorMessage(e));
        }
        // Also after an error: it usually means someone else got there first.
        await onChanged().catch(() => {});
        setBusy(false);
    }
    const shared = { league, teams, me, mine, canChange, settledBy, busy, run };
    return (
        <section className="gs-card" aria-label={league.format === 'versus' ? 'Your side' : 'Your partner'}>
            {tip && (
                <button
                    type="button"
                    className="gs-card__close"
                    aria-label="Close"
                    onClick={() => {
                        markTipSeen(tip);
                        setClosed(tip);
                    }}
                >
                    <ThinCloseIcon />
                </button>
            )}
            {league.format === 'versus' ? <SideCard {...shared} /> : <PartnerCard {...shared} />}
            {error && (
                <p className="tr-error" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}

interface CardProps {
    league: League;
    teams: LeagueTeam[];
    me: LeagueTeam;
    mine: number | null;
    canChange: boolean;
    /** When whoever is left gets a place at random, in a sentence. */
    settledBy: string;
    busy: boolean;
    run: (change: () => Promise<unknown>) => Promise<void>;
}

function SideCard({ league, teams, me, mine, canChange, settledBy, busy, run }: CardProps) {
    const [picked, setPicked] = useState<number | null>(null);
    const names = sideLabels(league.sideNames);
    if (mine === null) {
        return canChange ? (
            <>
                <h2>Pick your side</h2>
                <SidePicker league={league} teams={teams} value={picked} onChange={setPicked} />
                <p>If you don’t pick before {settledBy}, you’ll get a side at random.</p>
                <div className="gs-card__btns">
                    <Button disabled={busy || picked === null} onClick={() => run(() => pickSide(me.memberId, picked!))}>
                        {picked ? `Join ${names[picked - 1]}` : 'Join a side'}
                    </Button>
                </div>
            </>
        ) : (
            <>
                <h2>
                    {names[0]} against {names[1]}
                </h2>
                <p>{league.placedBy === 'host' ? 'Your league host will put you on a side.' : `You’ll get a side at random when ${settledBy}.`}</p>
            </>
        );
    }
    const mates = teams.filter((t) => t.group === mine && t.memberId !== me.memberId);
    const other = 3 - mine;
    const room = teams.filter((t) => t.group === other).length < perSide(league);
    return (
        <>
            <h2>You’re on {names[mine - 1]}</h2>
            <p>
                {mates.length ? `With ${mates.map((t) => t.ownerName).join(', ')}.` : 'Nobody else is on this side yet.'} Your score adds to your side’s all season.
            </p>
            {canChange && room && (
                <div className="gs-card__btns">
                    <Button variant="secondary" disabled={busy} onClick={() => run(() => pickSide(me.memberId, other))}>
                        Switch to {names[other - 1]}
                    </Button>
                </div>
            )}
        </>
    );
}

function PartnerCard({ teams, me, mine, league, canChange, settledBy, busy, run }: CardProps) {
    const [picked, setPicked] = useState<number | null>(null);
    const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
    const [leaving, setLeaving] = useState(false);
    const partner = mine === null ? undefined : teams.find((t) => t.group === mine && t.memberId !== me.memberId);

    if (partner) {
        return (
            <>
                <h2>You and {partner.ownerName} are partners</h2>
                <div className="gs-card__team">
                    <TeamWho team={partner} />
                </div>
                <p>Your scores add up all season. You each have your own team and set your own lineup.</p>
                {canChange && (
                    <div className="gs-card__btns">
                        {leaving ? (
                            <>
                                <Button variant="secondary" disabled={busy} onClick={() => run(() => leavePartner(me.memberId)).then(() => setLeaving(false))}>
                                    Yes, split up
                                </Button>
                                <Button variant="tertiary" disabled={busy} onClick={() => setLeaving(false)}>
                                    Stay partners
                                </Button>
                            </>
                        ) : (
                            <button type="button" className="gs-link" onClick={() => setLeaving(true)}>
                                Change partner
                            </button>
                        )}
                    </div>
                )}
            </>
        );
    }
    if (!canChange) {
        return (
            <>
                <h2>You’ll have a partner</h2>
                <p>{league.placedBy === 'host' ? 'Your league host picks who you play with.' : `You’ll get one at random when ${settledBy}.`} Your scores add up all season.</p>
            </>
        );
    }

    const free = teams.filter((t) => t.group === null && t.memberId !== me.memberId);
    const asking = free.filter((t) => t.ask === me.memberId);
    const asked = free.find((t) => t.memberId === me.ask);
    const others = free.filter((t) => !asking.includes(t));
    const atRandom = `If you don’t have a partner when ${settledBy}, you’ll get one at random.`;

    async function copyLink() {
        await run(async () => {
            const url = link?.url ?? (await partnerLink(me.memberId));
            setLink({ url, copied: await copyText(url) });
        });
    }
    const linkButton = (
        <button type="button" className="copy-btn" disabled={busy} onClick={copyLink}>
            {link?.copied ? 'Link copied' : 'Copy partner link'} {link?.copied ? <CheckIcon size={16} /> : <LinkSimpleIcon size={16} />}
        </button>
    );
    const linkNote = link && (
        <p className="gs-fine">
            {link.copied ? 'Send it to one person. They join as your partner when they open it.' : <>Copy this link and send it to one person: <span className="gs-url">{link.url}</span></>}
        </p>
    );

    return (
        <>
            {asking.map((t) => (
                <div key={t.memberId} className="gs-ask">
                    <h2>{t.ownerName} wants to be your partner</h2>
                    <div className="gs-card__team">
                        <TeamWho team={t} />
                    </div>
                    <p>Your scores and {t.ownerName}’s will add up all season. You each keep your own team.</p>
                    <div className="gs-card__btns">
                        <Button disabled={busy} onClick={() => run(() => answerPartner(me.memberId, t.memberId, true))}>
                            Be partners
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => run(() => answerPartner(me.memberId, t.memberId, false))}>
                            No thanks
                        </Button>
                    </div>
                </div>
            ))}
            {asked ? (
                <>
                    <h2>Waiting for {asked.ownerName} to answer</h2>
                    <div className="gs-card__team">
                        <TeamWho team={asked} />
                    </div>
                    <p>{atRandom}</p>
                    <div className="gs-card__btns">
                        <Button variant="secondary" disabled={busy} onClick={() => run(() => askPartner(me.memberId, null))}>
                            Ask someone else
                        </Button>
                        {linkButton}
                    </div>
                    {linkNote}
                </>
            ) : (
                asking.length === 0 && (
                    <>
                        <h2>Find a partner</h2>
                        <p>{others.length ? 'Pick someone to ask, or send a link to a friend who hasn’t joined yet.' : 'Nobody else is free yet. Send a link to a friend who hasn’t joined.'} {atRandom}</p>
                        {others.length > 0 && <PartnerPicker teams={others} value={picked} onChange={setPicked} />}
                        <div className="gs-card__btns">
                            {others.length > 0 && (
                                <Button disabled={busy || !others.some((t) => t.memberId === picked)} onClick={() => run(() => askPartner(me.memberId, picked))}>
                                    {others.find((t) => t.memberId === picked) ? `Ask ${others.find((t) => t.memberId === picked)!.ownerName}` : 'Ask to be partners'}
                                </Button>
                            )}
                            {linkButton}
                        </div>
                        {linkNote}
                    </>
                )
            )}
        </>
    );
}

/** While the draft can't split everyone evenly: what it's waiting for, and what the host can do. */
export function UnevenNote({ league, teams, isHost }: { league: League; teams: LeagueTeam[]; isHost: boolean }) {
    const why = isPreDraft(league) && teams.length > 0 ? unevenText(league, teams) : null;
    if (!why) return null;
    const odd = teams.length % 2 === 1;
    return (
        <p className="gs-note" role="status">
            <strong>The draft can’t start yet.</strong> {why}
            {isHost && (odd ? ' Invite one more player, or change the format in League settings.' : ' Move someone in League settings, under Format.')}
        </p>
    );
}
