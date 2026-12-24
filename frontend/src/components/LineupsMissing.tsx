import { Link } from 'react-router-dom';
import { Tooltip } from 'gymcord-design-system';
import { useSeason } from '../lib/SeasonContext';
import { LineupIcon } from './LineupIcons';

/** Beside a team's name: nobody is up yet for the open week. The same symbol as in the league list, with its meaning when you point at it. */
export function NoLineupMark({ show, you = false }: { show: boolean; you?: boolean }) {
    const { week } = useSeason();
    if (!show) return null;
    const text = `${you ? 'You haven’t set your' : 'This player hasn’t set their'} Week ${week} lineup yet`;
    return (
        <span className="lb-nolineup">
            {'\u2060'}
            <Tooltip content={text}>
                <span role="img" aria-label={text}>
                    <LineupIcon name="clipboard" size={16} />
                </span>
            </Tooltip>
        </span>
    );
}

/** "Fri 9 AM", in the viewer's time zone. Only shown 2 days ahead, so it needs no date. */
const shortLock = (d: Date) =>
    new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', ...(d.getMinutes() ? { minute: '2-digit' } : {}) }).format(d).replace(',', '');

/** Above the teams: how many still need a lineup, which also says what the symbol means. */
export function LineupsMissingNote({ count, mine, week, lock, me }: { count: number; mine: boolean; week: number; lock: Date; me: number }) {
    if (count === 0) return null;
    const others = count - (mine ? 1 : 0);
    return (
        <p className="lb-missing">
            <LineupIcon name="clipboard" size={16} />
            <span>
                {mine ? (
                    <>
                        You{others > 0 && ` and ${others} other${others === 1 ? '' : 's'}`} still need a Week {week} lineup by {shortLock(lock)}.{' '}
                        <Link to={`/leagues/${me}/lineups/${week}`}>Set yours</Link>
                    </>
                ) : (
                    `${count} team${count === 1 ? ' still needs' : 's still need'} a Week ${week} lineup by ${shortLock(lock)}.`
                )}
            </span>
        </p>
    );
}
