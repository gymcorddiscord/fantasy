import { useRef, useState } from 'react';
import { SegmentedToggle } from 'gymcord-design-system';
import { ShareImageDialog } from './ShareImageDialog';
import { Switch } from './Switch';
import type { Gymnast } from '../lib/api';
import { seasonHeadline, type Drafting, type SeasonSoFar } from '../lib/allTeams';
import { badgeColor, drawAllTeams, pictureText, type AllTeamsPicture, type DraftPart, type SeasonPart } from '../lib/allTeamsImage';
import { leagueIconComponent } from '../lib/leagueIcons';

export type AllTeamsTab = 'drafting' | 'performance';

/** The pictures of all your teams, with a switch for everything that can be left out. Before there are scores it's only the drafts. */
export function ShareAllTeams({ start, year, drafting, season, scorer, onClose }: { start: AllTeamsTab; year: number; drafting: Drafting | null; season: SeasonSoFar | null; scorer: Gymnast | undefined; onClose: () => void }) {
    const [tab, setTab] = useState(start);
    const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
    const icons = useRef<HTMLDivElement>(null);

    const drafts: [DraftPart, string][] = drafting
        ? ([
              ['schools', 'Schools'],
              ['conferences', 'Conferences'],
              drafting.repeated.length > 0 && ['repeated', 'Most drafted'],
              ['leagues', 'Leagues'],
              ['picks', 'Picks'],
              ['different', 'Different gymnasts'],
              drafting.freshmen > 0 && ['freshmen', 'Freshmen'],
              drafting.elite > 0 && ['elite', 'Competed elite'],
              drafting.states.length > 0 && ['state', 'Top state'],
              drafting.major && ['major', 'Top major']
          ].filter(Boolean) as [DraftPart, string][])
        : [];
    const results: [SeasonPart, string][] = season
        ? ([
              season.places.some((p) => p.rank !== null) && ['places', 'Places'],
              season.scorers.length > 0 && ['scorer', 'Top scorer'],
              season.best && !seasonHeadline(season).best && ['best', 'Best week'],
              season.wins > 0 && ['wins', 'Weekly wins'],
              season.tens > 0 && ['tens', 'Perfect 10s']
          ].filter(Boolean) as [SeasonPart, string][])
        : [];
    const parts = tab === 'drafting' ? drafts : results;
    const shown = new Set(parts.map(([p]) => p).filter((p) => !hidden.has(p)));

    const picture = (): AllTeamsPicture =>
        tab === 'drafting'
            ? { kind: 'drafting', year, d: drafting!, show: shown as Set<DraftPart> }
            : {
                  kind: 'performance',
                  year,
                  x: season!,
                  scorer,
                  show: shown as Set<SeasonPart>,
                  iconOf: (m) => {
                      const svg = icons.current?.querySelector(`[data-league="${m.id}"] svg`)?.cloneNode(true) as SVGElement | undefined;
                      if (!svg) return null;
                      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
                      svg.setAttribute('width', '128');
                      svg.setAttribute('height', '128');
                      return svg.outerHTML.replace(/currentColor/g, badgeColor(m));
                  }
              };

    return (
        <>
            <ShareImageDialog
                title="Share all your teams"
                alt={pictureText(picture())}
                fileName={`my-${year}-${tab === 'drafting' ? 'drafts' : 'season'}.png`}
                drawKey={`${tab}:${[...shown].join()}`}
                draw={() => drawAllTeams(picture())}
                onClose={onClose}
                options={
                    <div className="so at-share">
                        {drafting && season && (
                            <div className="toggle-block">
                                <SegmentedToggle
                                    size="sm"
                                    value={tab}
                                    onChange={setTab}
                                    options={[
                                        { value: 'drafting', label: 'Drafting' },
                                        { value: 'performance', label: 'Performance' }
                                    ]}
                                />
                            </div>
                        )}
                        <p className="so__label">Show in the picture</p>
                        <div className="at-share__list">
                            {parts.map(([part, label]) => (
                                <Switch
                                    key={part}
                                    on={!hidden.has(part)}
                                    onChange={(on) =>
                                        setHidden((was) => {
                                            const next = new Set(was);
                                            if (on) next.delete(part);
                                            else next.add(part);
                                            return next;
                                        })
                                    }
                                >
                                    {label}
                                </Switch>
                            ))}
                        </div>
                    </div>
                }
            />
            {/* The league icons, for the picture to copy. */}
            <div ref={icons} hidden>
                {season?.places.map(({ m }) => {
                    const Icon = leagueIconComponent(m.league.leagueIcon);
                    return (
                        <span key={m.id} data-league={m.id}>
                            <Icon size={64} />
                        </span>
                    );
                })}
            </div>
        </>
    );
}
