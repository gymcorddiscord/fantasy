import { useEffect, useRef, useState } from 'react';
import { CalendarIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, SegmentedToggle } from 'gymcord-design-system';
import { now } from '../lib/season';
import { dayName, isSameDay, rangeName, twoWeeks, weeksAhead } from '../lib/twoWeeks';

/**
 * Picks a day and a time. It shows two weeks, starting with this one, so the time fits right under the days.
 * The arrows go further ahead. Use this one everywhere: the design system's shows a whole month and gets cut off in
 * pop-ups. In a pop-up it takes room of its own (styles/screens.css) and stays open until you tap the date again:
 * closing on a press outside would move Save away before the click lands.
 */
export function DateTimePicker({ value, onChange, label, latest }: { value: Date; onChange: (date: Date) => void; label: string; /** The last day someone can pick, if there is one. */ latest?: Date }) {
    const box = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    /** How many times two weeks ahead. */
    const [page, setPage] = useState(0);

    useEffect(() => {
        if (!open) return;
        box.current?.querySelector('.gds-datetimepicker__panel')?.scrollIntoView({ block: 'nearest' });
        if (box.current?.closest('.gds-dialog')) return;
        const press = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
        const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        document.addEventListener('mousedown', press);
        document.addEventListener('keydown', key);
        return () => {
            document.removeEventListener('mousedown', press);
            document.removeEventListener('keydown', key);
        };
    }, [open]);

    function toggle() {
        if (!open) setPage(weeksAhead(value, now()));
        setOpen(!open);
    }
    const change = (hours: number, minutes: number, day: Date = value) =>
        onChange(new Date(day.getFullYear(), day.getMonth(), day.getDate(), (hours + 24) % 24, (minutes + 60) % 60));

    const today = now();
    const days = twoWeeks(today, page);
    const [hour, minute] = [value.getHours(), value.getMinutes()];
    const time = value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

    return (
        <div ref={box} className="date-time">
            <div className="gds-datetimepicker">
                <span className="gds-datetimepicker__label">{label}</span>
                <button type="button" className="gds-datetimepicker__trigger" aria-expanded={open} onClick={toggle}>
                    <CalendarIcon size={16} className="gds-datetimepicker__icon" />
                    <span className="gds-datetimepicker__value">
                        {value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · {time}
                    </span>
                </button>
                {open && (
                    <div className="gds-datetimepicker__panel">
                        <div className="gds-datetimepicker__monthnav">
                            <button type="button" className="gds-datetimepicker__navbtn" aria-label="Two weeks earlier" disabled={page === 0} onClick={() => setPage(page - 1)}>
                                <ChevronLeftIcon size={16} />
                            </button>
                            <span className="gds-datetimepicker__monthlabel" aria-live="polite">{rangeName(days)}</span>
                            <button type="button" className="gds-datetimepicker__navbtn" aria-label="Two weeks later" disabled={latest !== undefined && page >= weeksAhead(latest, today)} onClick={() => setPage(page + 1)}>
                                <ChevronRightIcon size={16} />
                            </button>
                        </div>
                        <div className="gds-datetimepicker__weekdays" aria-hidden="true">
                            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}
                        </div>
                        <div className="gds-datetimepicker__grid">
                            {days.map((day) => {
                                const chosen = isSameDay(day, value);
                                const isToday = isSameDay(day, today);
                                return (
                                    <button
                                        key={day.getTime()}
                                        type="button"
                                        className={`gds-datetimepicker__day${chosen ? ' gds-datetimepicker__day--selected' : isToday ? ' gds-datetimepicker__day--today' : ''}`}
                                        aria-label={day.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
                                        aria-pressed={chosen}
                                        aria-current={isToday ? 'date' : undefined}
                                        disabled={!chosen && !isToday && (day < today || (latest !== undefined && day > latest))}
                                        onClick={() => change(hour, minute, day)}
                                    >
                                        {dayName(day)}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="gds-datetimepicker__time">
                            <Stepper name="hour" shown={hour % 12 || 12} onStep={(by) => change(hour + by, minute)} />
                            <span className="gds-datetimepicker__colon">:</span>
                            <Stepper name="minute" shown={minute} onStep={(by) => change(hour, minute + by * 5)} />
                            <SegmentedToggle
                                size="sm"
                                value={hour >= 12 ? 'pm' : 'am'}
                                onChange={(v) => change((hour % 12) + (v === 'pm' ? 12 : 0), minute)}
                                options={[{ value: 'am', label: 'AM' }, { value: 'pm', label: 'PM' }]}
                            />
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

function Stepper({ name, shown, onStep }: { name: string; shown: number; onStep: (by: 1 | -1) => void }) {
    return (
        <div className="gds-datetimepicker__stepper">
            <button type="button" aria-label={`Increase ${name}`} onClick={() => onStep(1)}>
                <ChevronUpIcon size={14} />
            </button>
            <span>{String(shown).padStart(2, '0')}</span>
            <button type="button" aria-label={`Decrease ${name}`} onClick={() => onStep(-1)}>
                <ChevronDownIcon size={14} />
            </button>
        </div>
    );
}
