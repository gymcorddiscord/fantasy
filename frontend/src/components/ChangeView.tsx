import { useEffect } from 'react';
import { InfoIcon } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import type { Stat } from '../lib/seasonStats';
import { START_VIEWS, VIEW_ABOUT, VIEW_GROUPS, type View } from '../lib/statsView';

/** One place to tick what the table shows. On computers it opens above the table, so the columns can be seen changing. */
export function ChangeView({ view, shown, event, room, phone, training, onChange, onReset, onExplain, onClose }: { view: View; /** The stats on screen: on a narrow window, fewer than were picked. */ shown: Stat[]; event: number | 'all'; room: number; phone: boolean; /** There's fall training to show. */ training: boolean; onChange: (v: View) => void; onReset: () => void; /** Opens what each stat means. */ onExplain: () => void; onClose: () => void }) {
    const at = event === 'all' ? 'all' : 'one';
    const start = START_VIEWS[phone ? 'phone' : 'computer'];
    // What's ticked is what's on screen, so a tick never does something you can't see.
    const on = shown;
    // With room for one, ticking another swaps them.
    const swap = room === 1;
    const full = !swap && on.length >= room;
    const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((x) => b.includes(x));
    const changed = !same(view.all, start.all) || !same(view.one, start.one) || !same(view.about, start.about) || view.trend !== start.trend;
    const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

    useEffect(() => {
        if (phone) return;
        // A pop-up or menu on top closes first.
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"], [role="menu"]')) onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phone]);

    const tick = (key: string, name: string, checked: boolean, change: () => void, off?: string, type: 'checkbox' | 'radio' = 'checkbox') => (
        <label key={key} className={off ? 'cv__off' : undefined} title={off}>
            <input type={type} name={type === 'radio' ? 'stat' : undefined} checked={checked} disabled={Boolean(off)} onChange={change} />
            {name}
        </label>
    );
    const stat = (value: Stat, name: string) => {
        const checked = on.includes(value);
        const off = !checked && full ? 'Untick a stat to make room' : checked && !swap && on.length === 1 ? 'The table needs at least one stat' : undefined;
        return tick(value, name, checked, () => onChange({ ...view, [at]: swap ? [value] : flip(on, value) }), off, swap ? 'radio' : 'checkbox');
    };
    // The trend line says Improving in words, so one event on computers doesn't offer it twice.
    const offered = (v: Stat | 'trend') => (v === 'trend' ? at === 'one' && !phone : v === 'training' ? training : v === 'best' ? at === 'all' : v !== 'improving' || at === 'all' || phone);
    const offers = VIEW_GROUPS.flatMap((g) => g.items).filter((i) => i.value !== 'trend' && offered(i.value)).length;
    const groups = (
        <div className="cv__groups">
            {/* Phones have room for one stat on All, and the menu above the table picks it. */}
            {(!phone || at === 'one') &&
                VIEW_GROUPS.map((g) => (
                    <div key={g.title} role="group" aria-label={g.title}>
                        <h2>{g.title}</h2>
                        {g.items.filter((i) => offered(i.value)).map(({ value, name }) => (value === 'trend' ? tick(value, name, view.trend, () => onChange({ ...view, trend: !view.trend })) : stat(value, name)))}
                    </div>
                ))}
            <div role="group" aria-label="About her">
                <h2>About her</h2>
                {VIEW_ABOUT.filter((a) => !phone || a.value !== 'class').map(({ value, name }) => tick(value, name, view.about.includes(value), () => onChange({ ...view, about: flip(view.about, value) })))}
            </div>
        </div>
    );
    const count = room > 1 && room < offers && <p aria-live="polite" className={full ? 'cv__full' : undefined}>{full ? `${room} of ${room}. Untick one to swap.` : `${on.length} of ${room} stats`}</p>;
    const reset = (
        <button type="button" className="dl-link cv__reset" disabled={!changed} onClick={(e) => {
            // The button turns off, so the keyboard moves to the first box.
            e.currentTarget.closest('.cv')?.querySelector<HTMLElement>('input')?.focus();
            onReset();
        }}>
            Reset to default
        </button>
    );

    // Phones on All only tick things about her here, and those need no explaining. The i by the title has the rest.
    const explain = !(phone && at === 'all') && <button type="button" className="dl-link cv__explain" onClick={onExplain}><InfoIcon size={16} /> What these mean</button>;
    const foot = <div className="cv__foot">{explain}{count}{reset}</div>;

    if (phone) {
        return (
            <Dialog open title="Change view" onClose={onClose} actions={<button type="button" className="pf__show" onClick={onClose}>Done</button>}>
                <div className="cv cv--phone">
                    {at === 'one' && foot}
                    {groups}
                    {at === 'all' && foot}
                </div>
            </Dialog>
        );
    }
    return (
        <section className="cv" id="change-view" aria-label="Change view">
            {groups}
            {foot}
        </section>
    );
}
