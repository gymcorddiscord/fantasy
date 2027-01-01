import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, ChevronLeftIcon, LoadingIndicator, SegmentedToggle, ShareFatIcon } from 'gymcord-design-system';
import { GymnastSheet } from '../components/GymnastSheet';
import { LeagueBadge } from '../components/LeagueBadge';
import { SchoolLogo } from '../components/SchoolLogo';
import { useToast } from '../components/Toast';
import { ShareAllTeams, type AllTeamsTab } from '../components/ShareAllTeams';
import { oneOf, useKept } from '../lib/kept';
import { byPlace, draftHeadline, LOGOS, placeColumns, placeText, preseasonHeadline, seasonHeadline, sideText, type BestWeek, type Drafting, type OnTeams, type Place, type SeasonSoFar } from '../lib/allTeams';
import { draftedTeams, loadDrafting, loadPerformance, type Performance } from '../lib/allTeamsLoad';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { pageBeforeTeams } from '../lib/lastPage';
import { logoCloud } from '../lib/logoCloud';
import { useLoad } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { weekStatus } from '../lib/season';
import '../styles/all-teams.css';
import '../styles/roster.css';

const nameOf = (g: Gymnast) => `${g.firstName} ${g.lastName}`;
type Pick = (g: Gymnast) => void;

/** Stats across every team you have, and two pictures of them to share. Opens from the league list. */
export function AllTeams() {
    const toast = useToast();
    const season = useSeason();
    const [params, setParams] = useSearchParams();
    const asked = params.get('tab');
    const tab: AllTeamsTab = asked === 'drafting' || asked === 'performance' ? asked : season.phase === 'preseason' ? 'drafting' : 'performance';
    const [mine, setMine] = useState<LeagueMembership[] | null>(null);
    const [drafting, setDrafting] = useState<Drafting | null>(null);
    const [performance, setPerformance] = useState<Performance | null>(null);
    const [failed, setFailed] = useState(false);
    const [tries, setTries] = useState(0);
    const [selected, setSelected] = useState<Gymnast | null>(null);
    const [sharing, setSharing] = useState(false);
    const [opening, setOpening] = useState(false);

    useLoad(
        async (run) => {
            if (!run.refresh) setFailed(false);
            try {
                const teams = (!run.refresh && mine) || draftedTeams(await api.myLeagues());
                const load = async () => {
                    if (teams.length === 0) return;
                    // Only what's being looked at.
                    if (tab === 'drafting') {
                        const next = await loadDrafting(teams, season, run.refresh);
                        if (!run.stale) setDrafting(next);
                    } else {
                        const next = await loadPerformance(teams, season, run.refresh);
                        if (!run.stale) setPerformance(next);
                    }
                };
                await load();
                if (run.stale) return;
                setMine(teams);
                setFailed(false);
            } catch (e) {
                if (run.refresh) throw e;
                if (!run.stale) setFailed(true);
            }
        },
        [tab, tries, season.season, season.week, season.phase]
    );

    /** The pop-up has both pictures, so it also needs the tab that hasn't been opened. Without that one it shows the other. */
    async function share() {
        setOpening(true);
        await Promise.all([
            drafting ?? loadDrafting(mine!, season).then((d) => (setDrafting(d), d), () => null),
            performance ?? (season.phase === 'preseason' ? null : loadPerformance(mine!, season).then((p) => (setPerformance(p), p), () => null))
        ]).then(([d, p]) => (d?.picks || p?.now === 'season' ? setSharing(true) : toast('That didn’t load. Try again in a moment.', 'info')));
        setOpening(false);
    }

    const empty = mine?.length === 0;
    const ready = mine !== null && (empty || (tab === 'drafting' ? drafting : performance) !== null);
    const results = performance?.now === 'season' ? performance.season : null;
    const canShare = ready && !failed && !empty && (results !== null || drafting?.picks !== 0);

    return (
        <main className="page at" data-load-failed={failed || undefined}>
            <div className="gt-top at-head">
                <Link to={pageBeforeTeams()} className="gt-back" aria-label="Back" title="Back">
                    <ChevronLeftIcon size={20} />
                </Link>
                <div className="gt-top__title">
                    <h1 className="page-title">All teams</h1>
                </div>
                {canShare && (
                    <Button variant="secondary" icon={<ShareFatIcon size={18} />} disabled={opening} onClick={share}>
                        Share
                    </Button>
                )}
            </div>
            {!empty && (
                <div className="toggle-block at-tabs">
                    <SegmentedToggle
                        size="sm"
                        value={tab}
                        onChange={(t) => setParams({ tab: t }, { replace: true })}
                        options={[
                            { value: 'drafting', label: 'Drafting' },
                            { value: 'performance', label: 'Performance' }
                        ]}
                    />
                </div>
            )}
            {failed ? (
                <div className="at-failed">
                    <p>Your teams didn’t load.</p>
                    <Button variant="secondary" onClick={() => setTries(tries + 1)}>
                        Try again
                    </Button>
                </div>
            ) : !ready ? (
                <div className="full-page-loader">
                    <LoadingIndicator />
                </div>
            ) : empty ? (
                <p className="at-sub">Your teams show up here once they’ve drafted.</p>
            ) : tab === 'drafting' ? (
                drafting!.picks > 0 ? <DraftingTab d={drafting!} onPick={setSelected} /> : <p className="at-sub">Your picks show up here once your teams have gymnasts.</p>
            ) : performance!.now === 'season' ? (
                <SeasonTab x={performance!.season} scorers={performance!.scorers} onPick={setSelected} />
            ) : (
                <BeforeScores p={performance!.before} started={weekStatus(season.season, Math.min(...mine!.map((m) => m.league.firstWeek)), season.now) !== 'open'} week={Math.min(...mine!.map((m) => m.league.firstWeek))} />
            )}
            <GymnastSheet gymnast={selected} season={season.season} onClose={() => setSelected(null)} />
            {sharing && (drafting || results) && (
                <ShareAllTeams start={results && tab === 'performance' ? 'performance' : 'drafting'} year={season.season} drafting={drafting?.picks ? drafting : null} season={results} scorer={results && performance?.now === 'season' ? performance.scorers.get(results.scorers[0]?.gymnastId) : undefined} onClose={() => setSharing(false)} />
            )}
        </main>
    );
}

function Badge({ m, size, label }: { m: LeagueMembership; size: number; /** Say whose it is, where no name is beside it. */ label?: boolean }) {
    return (
        <span className="at-badge" style={{ width: size, height: size }} {...(label && { role: 'img', 'aria-label': m.teamName, title: m.teamName })}>
            <LeagueBadge icon={m.league.leagueIcon} color1={m.teamColor1} color2={m.teamColor2} />
        </span>
    );
}

/** Numbers with what they count under them. */
function Numbers({ of }: { of: ([number | string, string] | null)[] }) {
    return (
        <dl className="at-nums">
            {of.map((x) => x && (
                <div key={x[1]} className={String(x[0]).length > 11 ? 'is-wide' : undefined}>
                    <dt>{x[1]}</dt>
                    <dd>{x[0]}</dd>
                </div>
            ))}
        </dl>
    );
}

/** The button under a list: what it opens, then "Show less" once everything is there. */
function More({ see, left, onMore, onLess }: { see: string; left: boolean; onMore: () => void; onLess: () => void }) {
    const less = (button: HTMLElement) => {
        const section = button.closest('section');
        onLess();
        // The list gets a lot shorter, so its start can end up far above the screen.
        requestAnimationFrame(() => section?.scrollIntoView({ block: 'nearest' }));
    };
    return (
        <button type="button" className="at-more" onClick={(e) => (left ? onMore() : less(e.currentTarget))}>
            {left ? see : 'Show less'}
        </button>
    );
}

/** A list that starts short and grows a few at a time. */
function useMore<T>(key: string, of: T[]) {
    const [n, setN] = useKept(key, LISTED, (v) => Number.isInteger(v) && v >= LISTED);
    const grew = useRef(false);
    const list = useRef<HTMLOListElement>(null);
    const left = of.length - n;
    useEffect(() => {
        // Keyboards and screen readers go on at the first new name.
        if (grew.current) list.current?.children[n - MORE]?.querySelector('button')?.focus({ preventScroll: true });
        grew.current = false;
    }, [n]);
    return { list, shown: of.slice(0, n), more: of.length > LISTED && <More see={`See ${Math.min(left, MORE)} more`} left={left > 0} onMore={() => ((grew.current = true), setN(n + MORE))} onLess={() => setN(LISTED)} /> };
}

/** Everything that was counted, in two columns, one tap away. */
function FullList({ id, see, of }: { /** One of its kind on the page. */ id: string; see: string; of: { key: string | number; icon?: ReactNode; name: string; n: number }[] }) {
    const [open, setOpen] = useKept(`all-${id}`, false);
    return (
        <div className="at-full">
            {open && (
                <ol className="at-two">
                    {of.map((x) => (
                        <li key={x.key}>
                            {x.icon}
                            <span>{x.name}</span>
                            <span>{x.n}</span>
                        </li>
                    ))}
                </ol>
            )}
            <More see={see} left={!open} onMore={() => setOpen(true)} onLess={() => setOpen(false)} />
        </div>
    );
}

// ---- drafting --------------------------------------------------------------

function DraftingTab({ d, onPick }: { d: Drafting; onPick: Pick }) {
    const [who, setWho] = useKept<'all' | 'freshmen'>('who', 'all', oneOf('all', 'freshmen'));
    const head = draftHeadline(d);
    const freshmen = d.repeatedFreshmen.length > 0 && d.repeatedFreshmen.length < d.repeated.length;
    return (
        <>
            <section className="at-hero">
                <h2>{head.title}</h2>
                <p className="at-sub">{head.detail}</p>
                <LogoCloud schools={d.schools.slice(0, LOGOS)} />
                {d.schools[0].n > 1 && <p className="at-cap">The bigger the logo, the more picks.</p>}
                {d.schools.length > 1 && <FullList id="schools" see={`See all ${d.schools.length} schools`} of={d.schools.map(({ team, n }) => ({ key: team.id, icon: <SchoolLogo team={team} size={24} />, name: team.shortName, n }))} />}
                {d.conferences.length > 1 && (
                    <>
                        <div className="at-conf" aria-hidden="true">
                            {d.conferences.map((c) => (
                                <span key={c.name} style={{ flexGrow: c.n }} />
                            ))}
                        </div>
                        <ul className="at-conf-key" aria-label="Picks by conference">
                            {d.conferences.map((c) => (
                                <li key={c.name}>
                                    <i />
                                    {c.name} <b>{c.n}</b>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>
            {d.teams > 1 && (
                <section className="at-sec">
                    {d.repeated.length === 0 ? (
                        <h2>Every gymnast is on just one of your teams</h2>
                    ) : (
                        <>
                            <div className="at-sec__head">
                                <h2>Most drafted</h2>
                                {freshmen && (
                                    <SegmentedToggle
                                        size="sm"
                                        value={who}
                                        onChange={setWho}
                                        options={[
                                            { value: 'all', label: 'All' },
                                            { value: 'freshmen', label: 'Freshmen' }
                                        ]}
                                    />
                                )}
                            </div>
                            <MostDrafted key={who} of={who === 'freshmen' && freshmen ? d.repeatedFreshmen : d.repeated} teams={d.teams} onPick={onPick} />
                        </>
                    )}
                </section>
            )}
            {d.states.length > 0 && <HomeStates of={d.states} all={d.allStates} />}
            <Numbers of={[[d.different, 'unique gymnasts'], d.freshmen > 0 ? [d.freshmen, d.freshmen === 1 ? 'freshman' : 'freshmen'] : null, d.elite > 0 ? [d.elite, 'competed elite'] : null, d.major && [d.major.name, `top major, ${d.major.n} of ${d.different}`]]} />
        </>
    );
}

function LogoCloud({ schools }: { schools: Drafting['schools'] }) {
    const ref = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    // Before the first frame, or everything below the logos jumps down once they have their room.
    useLayoutEffect(() => {
        setWidth(ref.current!.getBoundingClientRect().width);
        const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
        watch.observe(ref.current!);
        return () => watch.disconnect();
    }, []);
    const { spots, height } = useMemo(() => logoCloud(schools, width), [schools, width]);
    return (
        <div className="at-cloud" ref={ref} style={{ height }} role="list" aria-label="Schools by picks">
            {spots.map((s, i) => (
                <span key={s.team.id} role="listitem" title={`${s.team.shortName}: ${schools[i].n}`} style={{ left: s.x, top: s.y, width: s.size, height: s.size }}>
                    <SchoolLogo team={s.team} size={s.size} />
                </span>
            ))}
        </div>
    );
}

const LISTED = 5;
/** How many "See more" adds. */
const MORE = 10;
/** Most league icons after a name. */
const ICONS = 5;

function MostDrafted({ of, teams, onPick }: { of: OnTeams[]; teams: number; onPick: Pick }) {
    const { list, shown, more } = useMore('more-drafted', of);
    // One or two stand out. With more on top, nobody does.
    const top = of.filter((o) => o.teams.length === of[0].teams.length).length;
    return (
        <>
            <ol ref={list} className="at-who">
                {shown.map(({ g, teams: on }, i) => {
                    const big = top <= 2 && i < top;
                    return (
                        <li key={g.id} className={big ? 'is-top' : undefined}>
                            <SchoolLogo team={g.team} size={big ? 60 : 40} />
                            <span className="at-who__text">
                                <button type="button" className="at-who__name" onClick={() => onPick(g)}>
                                    {nameOf(g)}
                                </button>
                                <span className="at-on">
                                    {on.slice(0, ICONS).map((m) => (
                                        <Badge key={m.id} m={m} size={big ? 24 : 20} label />
                                    ))}
                                    {on.length > ICONS && <span>+{on.length - ICONS}</span>}
                                </span>
                            </span>
                            <span className="at-who__n">
                                {on.length}
                                {i === 0 && <small> of {teams} teams</small>}
                            </span>
                        </li>
                    );
                })}
            </ol>
            {more}
        </>
    );
}

function HomeStates({ of, all }: { of: Drafting['states']; all: Drafting['allStates'] }) {
    const others = all.slice(of.length);
    const [shapes, setShapes] = useState<Record<string, string> | null>(null);
    useEffect(() => {
        let gone = false;
        // All the outlines together are too big for every page.
        import('../lib/homeShapes.json').then(
            (x) => !gone && setShapes(x.default.states as Record<string, string>),
            () => {}
        );
        return () => {
            gone = true;
        };
    }, []);
    return (
        <section className="at-sec">
            <h2>{of.length === 1 ? 'Top home state' : 'Top home states'}</h2>
            <div className="at-states">
                {of.map(({ name, n }) => (
                    <figure key={name}>
                        <div>
                            {shapes?.[name] && (
                                <svg viewBox="0 0 256 256" aria-hidden="true" style={{ width: `${45 + 55 * (n / of[0].n)}%` }}>
                                    <path d={shapes[name]} />
                                </svg>
                            )}
                        </div>
                        <figcaption>
                            <b>{n}</b> {name}
                        </figcaption>
                    </figure>
                ))}
            </div>
            {others.length > 2 && <FullList id="states" see={`See ${others.length} more states`} of={others.map(({ name, n }) => ({ key: name, name, n }))} />}
        </section>
    );
}

// ---- performance -----------------------------------------------------------

/** Most league icons on top of each other. */
const STACK = 6;
/** Up to this many teams are a list right away. */
const FEW = 3;

/** Where your teams stand: icons in a column for each place, and a list of all of them one tap away. */
function Standing({ places, page, before }: { places: Place[]; /** The tab each row opens. */ page: string; before?: boolean }) {
    const few = places.length <= FEW;
    const [open, setOpen] = useKept('all-places', false);
    const columns = few ? [] : placeColumns(places);
    const sides = few ? [] : (['ahead', 'level', 'behind'] as const).map((side) => ({ side, of: places.filter((p) => p.side === side) })).filter((x) => x.of.length > 0);
    return (
        <>
            {columns.length > 0 && (
                <div className={`at-places${columns.length === 1 ? ' at-places--one' : ''}`}>
                    {columns.map((c) => (
                        <div key={c.rank} className={c.rank === 1 ? 'is-first' : undefined}>
                            {c.leagues.length > STACK && <span className="at-places__more">+{c.leagues.length - STACK}</span>}
                            <span className="at-places__stack">
                                {c.leagues.slice(0, STACK).map((m) => (
                                    <Badge key={m.id} m={m} size={40} label />
                                ))}
                            </span>
                            <span className="at-places__place">{c.label}</span>
                        </div>
                    ))}
                </div>
            )}
            {sides.length > 0 && (
                <div className="at-sides">
                    <h3>Versus leagues</h3>
                    {sides.map(({ side, of }) => (
                        <p key={side}>
                            <span>{sideText(side, before)}</span>
                            <span>
                                {of.slice(0, 4).map(({ m }) => (
                                    <Badge key={m.id} m={m} size={40} label />
                                ))}
                                {of.length > 4 && <span className="at-places__more">+{of.length - 4}</span>}
                            </span>
                        </p>
                    ))}
                </div>
            )}
            {(few || open) && <TeamList places={byPlace(places)} page={page} before={before} />}
            {!few && <More see={`See all ${places.length} teams`} left={!open} onMore={() => setOpen(true)} onLess={() => setOpen(false)} />}
        </>
    );
}

function TeamList({ places, page, before }: { places: Place[]; page: string; before?: boolean }) {
    return (
        <ol className="at-list">
            {places.map((p) => (
                    <li key={p.m.id}>
                        <Link to={`/leagues/${p.m.id}/${page}`}>
                            <Badge m={p.m} size={36} />
                            <span className="at-list__name">
                                {p.m.teamName}
                            </span>
                            <span className="at-list__end">{placeText(p, before)}</span>
                        </Link>
                    </li>
            ))}
        </ol>
    );
}

function BeforeScores({ p, started, week }: { p: Extract<Performance, { now: 'before' }>['before']; /** The first week has locked, and its scores aren't in yet. */ started: boolean; week: number }) {
    const title = preseasonHeadline(p);
    const few = p.places.length <= FEW;
    const shown = p.strongest.slice(0, 5);
    const left = p.places.length - p.strongest.length;
    return (
        <>
            {title && (
                <section className="at-hero">
                    <h2>{title}</h2>
                    <p className="at-sub">{few && left === 0 ? 'Scoring potential, going' : 'Going'} by last season’s scores{p.level10 && ', or Level 10 highs in leagues of freshmen'}</p>
                    {few && left === 0 ? <TeamListTop of={p.strongest} /> : <Standing places={p.places} page="analytics" before />}
                </section>
            )}
            {!few && shown.length > 1 && (
                <section className="at-sec">
                    <h2>Most scoring potential</h2>
                    {left > 0 && <p className="at-note at-note--head">Out of your {p.strongest.length} leagues that count {shown[0].place.m.league.countScore} scores</p>}
                    <TeamListTop of={shown} />
                </section>
            )}
            <p className="at-later">Your {title ? 'real ' : ''}places and top scorers show up here {started ? 'as soon as' : 'once'} Week {week} scores are in.</p>
        </>
    );
}

function TeamListTop({ of }: { of: { place: Place; total: number }[] }) {
    return (
        <ol className="at-list at-list--top">
            {of.map(({ place, total }) => (
                <li key={place.m.id}>
                    <Link to={`/leagues/${place.m.id}/analytics`}>
                        <Badge m={place.m} size={36} />
                        <span className="at-list__name">
                            {place.m.teamName}
                            <small>{placeText(place, true)}</small>
                        </span>
                        <span className="at-list__end">{total.toFixed(2)}</span>
                    </Link>
                </li>
            ))}
        </ol>
    );
}

function SeasonTab({ x, scorers, onPick }: { x: SeasonSoFar; scorers: Map<number, Gymnast>; onPick: Pick }) {
    const head = seasonHeadline(x);
    const { list, shown, more } = useMore('more-scorers', x.scorers);
    const most = x.scorers[0]?.points ?? 0;
    return (
        <>
            {head.best && (
                <section className="at-hero">
                    <h2>{head.title}</h2>
                    <p className="at-sub">{head.detail}</p>
                    <WeekChart b={x.best!} alone={x.places.length === 1} />
                </section>
            )}
            <section className={head.best ? 'at-sec' : 'at-hero'}>
                {/* "1st" and "place" stay on one line. */}
                <h2>{head.best ? 'Your places' : head.title.replace('1st place', '1st\u00a0place')}</h2>
                {!head.best && head.detail && <p className="at-sub">{head.detail}</p>}
                <Standing places={x.places} page="leaderboard" />
                {x.live && <p className="at-note">Week {x.week} scores are still coming in.</p>}
                {x.practice > 0 && <p className="at-note">{x.practice === x.places.length ? `Week ${x.week} is practice, so these places don’t count yet.` : `Week ${x.week} is practice in ${x.practice} of these leagues, so those places don’t count yet.`}</p>}
            </section>
            {x.best && !head.best && (
                <section className="at-sec">
                    <h2>Your best week</h2>
                    {x.best.countScore && <p className="at-note at-note--head">Out of your leagues that count {x.best.countScore} scores</p>}
                    <p className="at-big">{x.best.total.toFixed(3)}</p>
                    <p className="at-best">
                        {x.best.m.teamName}, Week {x.best.week}
                    </p>
                    <WeekChart b={x.best} alone={x.places.length === 1} />
                </section>
            )}
            {x.scorers.length > 0 && (
                <section className="at-sec">
                    <h2>Your top scorers</h2>
                    <p className="at-note at-note--head">Points added up across your teams</p>
                    <ol ref={list} className="at-pts">
                        {shown.map((p, i) => {
                            const g = scorers.get(p.gymnastId);
                            return g && (
                                <li key={p.gymnastId} className={i === 0 ? 'is-top' : undefined}>
                                    <SchoolLogo team={g.team} size={i === 0 ? 60 : 40} />
                                    <span className="at-pts__text">
                                        <span className="at-pts__row">
                                            <button type="button" className="at-who__name" onClick={() => onPick(g)}>
                                                {nameOf(g)}
                                            </button>
                                            <span>{p.points.toFixed(3)}</span>
                                        </span>
                                        <span className="at-pts__bar">
                                            <span style={{ width: `${(p.points / most) * 100}%` }} />
                                        </span>
                                    </span>
                                </li>
                            );
                        })}
                    </ol>
                    {more}
                </section>
            )}
            <Numbers of={[x.wins > 0 ? [x.wins, x.wins === 1 ? 'weekly win' : 'weekly wins'] : null, x.tens > 0 ? [x.tens, x.tens === 1 ? 'perfect 10' : 'perfect 10s'] : null]} />
        </>
    );
}

/** Your best team's weeks, and the average of all your teams as a dashed line. */
function WeekChart({ b, alone }: { b: BestWeek; alone: boolean }) {
    const n = b.weeks.length;
    if (n < 2) return null;
    const values = b.weeks.flatMap((w) => [w.team, alone ? null : w.average]).filter((v): v is number => v !== null);
    const low = Math.min(...values);
    const span = Math.max(...values) - low || 1;
    const x = (i: number) => 4 + (i * 74) / (n - 1);
    const y = (v: number) => 92 - ((v - low) / span) * 84;
    const line = (key: 'team' | 'average') => b.weeks.flatMap((w, i) => (w[key] === null ? [] : `${x(i)},${y(w[key]!)}`)).join(' ');
    const last = (key: 'team' | 'average') => b.weeks.map((w) => w[key]).filter((v) => v !== null).at(-1) ?? null;
    const team = last('team');
    const average = alone ? null : last('average');
    // Two numbers that end close together would cover each other.
    const near = team !== null && average !== null && Math.abs(y(team) - y(average)) < 15;
    const nudge = near ? (team! >= average! ? -8 : 8) : 0;
    const at = b.weeks.findIndex((w) => w.week === b.week);
    const skip = Math.ceil(n / 7);
    return (
        <>
            <div className="at-chart" role="img" aria-label={`${b.m.teamName} by week: ${b.weeks.map((w) => `Week ${w.week}, ${w.team === null ? 'nothing counted' : w.team.toFixed(3)}${alone || w.average === null ? '' : `, average ${w.average.toFixed(3)}`}`).join('; ')}`}>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    {!alone && <polyline className="is-average" points={line('average')} />}
                    <polyline points={line('team')} />
                </svg>
                <span className="at-dot" style={{ left: `${x(at)}%`, top: `${y(b.total)}%` }} />
                {team !== null && (
                    <span className="at-end" style={{ top: `${y(team) + nudge}%` }}>
                        {team.toFixed(3)}
                    </span>
                )}
                {average !== null && (
                    <span className="at-end at-end--average" style={{ top: `${y(average) - nudge}%` }}>
                        {average.toFixed(3)}
                    </span>
                )}
            </div>
            <div className="at-weeks" aria-hidden="true">
                {b.weeks.map((w, i) => i % skip === 0 && (
                    <Fragment key={w.week}>
                        <span style={i > 0 ? { left: `${x(i)}%` } : undefined}>{i === 0 ? `Week ${w.week}` : w.week}</span>
                    </Fragment>
                ))}
            </div>
            {!alone && (
                <p className="at-key" aria-hidden="true">
                    <span>
                        <i />
                        This team
                    </span>
                    <span>
                        <i className="is-average" />
                        Average of your teams
                    </span>
                </p>
            )}
        </>
    );
}
