import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, CloseIcon, Dialog, SearchIcon, SegmentedToggle } from 'gymcord-design-system';
import { useBackCloses } from '../lib/backButton';
import { usePopIn } from '../lib/motion';
import { normalize, rankSchools } from '../lib/search';

export interface PickOption {
    value: string;
    name: string;
    /** Other names a search finds it by. A school's come from the site's search rules, by its slug. */
    slug?: string;
    fullName?: string;
    /** Small, after the name. A search for exactly this finds it too. */
    note?: string;
    /** Already counted because this is picked, so there's nothing to tick. */
    within?: string;
    /** Nobody here fits the other filters. */
    empty?: boolean;
}

export interface PickGroup {
    title?: string;
    /** When every group has one, they're tabs on top and one shows at a time. */
    tab?: string;
    options: PickOption[];
    /** In the empty search box of this tab, which always has one then. */
    search?: string;
    /** Something else in this tab, in place of options. */
    body?: ReactNode;
    /** What `body` has picked counts for which tab opens first. */
    picked?: boolean;
    /** The option with a line above it. Left out of a search. */
    line?: string | null;
}

/** With fewer choices than this, there's nothing to search for. */
const SEARCH_FROM = 20;

function find(options: PickOption[], query: string): PickOption[] {
    if (!normalize(query)) return options;
    const found = rankSchools(options.map((option) => ({ slug: option.slug ?? option.value, name: option.fullName ?? option.name, shortName: option.name, option })), query).map((x) => x.option);
    return [...found, ...options.filter((o) => o.note && normalize(o.note) === normalize(query) && !found.includes(o))];
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}es`}`;

/** The room left above a phone's keyboard, which covers the bottom of the page without making it shorter. */
function useKeyboardRoom(ref: RefObject<HTMLElement | null>) {
    useEffect(() => {
        const view = window.visualViewport;
        if (!view) return;
        const fit = () => {
            const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
            const up = covered > 120 && view.scale < 1.01;
            ref.current?.style.setProperty('--keyboard', up ? `${covered}px` : '0px');
            ref.current?.classList.toggle('pp--short', up && view.height < 480);
        };
        fit();
        view.addEventListener('resize', fit);
        return () => view.removeEventListener('resize', fit);
    }, []);
}

/** Back, and what you're picking. */
export function PageHead({ title, back, backRef }: { title: string; back: () => void; backRef?: RefObject<HTMLButtonElement> }) {
    return (
        <div className="pp__head">
            <button type="button" ref={backRef} className="pp__back" aria-label="Back" onClick={back}>
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12.5 4 6.5 10l6 6" />
                </svg>
            </button>
            <h3>{title}</h3>
        </div>
    );
}

/**
 * The one way to pick from a long list, several at a time: a page of its own
 * with a search, a list of checkboxes, and what's picked in tags at the bottom.
 * The tags are down there so the list never moves under your finger.
 */
export function PickPage({
    title,
    groups,
    on,
    toggle,
    clear,
    back,
    bare,
    status,
    done,
    tags = true,
    none,
    hint,
    intro,
    focusSearch
}: {
    title: string;
    groups: PickGroup[];
    /** In the order they were picked, or any other the page keeps. */
    on: { value: string; name: string }[];
    toggle: (value: string) => void;
    clear: () => void;
    back: () => void;
    /** No Back or title: it opens right under a button that says the same. */
    bare?: boolean;
    /** Above the buttons, about what's picked. */
    status?: ReactNode;
    done: { label: string; onClick: () => void };
    /** What's picked, at the bottom. Off when nearly everything is. */
    tags?: boolean;
    /** After "No match", when a search finds nobody. */
    none?: string;
    /** In the empty search box. With one, there's always a search. */
    hint?: string;
    /** Above the first choice. */
    intro?: string;
    /** Ready to type. Not on phones, where the keyboard would cover the list. */
    focusSearch: boolean;
}) {
    const [query, setQuery] = useState('');
    const page = useRef<HTMLDivElement>(null);
    const box = useRef<HTMLInputElement>(null);
    const backButton = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    useKeyboardRoom(page);
    const tabbed = groups.length > 1 && groups.every((g) => g.tab);
    // Opens on the first tab with something picked.
    const [tab, setTab] = useState(() => (tabbed ? (groups.find((g) => g.picked || g.options.some((o) => on.some((x) => x.value === o.value))) ?? groups[0]).tab : undefined));
    const here = tabbed ? groups.filter((g) => g.tab === tab) : groups;
    const long = here.reduce((n, g) => n + g.options.length, 0) >= SEARCH_FROM;
    const searchable = tabbed ? Boolean(here[0]?.search) || long : Boolean(hint) || long;
    useEffect(() => {
        const first = focusSearch && searchable ? box.current : backButton.current ?? list.current?.querySelector('input');
        first?.focus({ preventScroll: true });
    }, []);
    const searching = normalize(query) !== '';
    const shown = here.map((g) => ({ ...g, options: find(g.options, query) })).filter((g) => g.options.length > 0);
    const matches = shown.reduce((n, g) => n + g.options.length, 0);
    const picked = new Set(on.map((o) => o.value));
    function search(text: string) {
        setQuery(text);
        if (list.current) list.current.scrollTop = 0;
    }
    function tick(value: string) {
        toggle(value);
        // Still typing: the next search replaces this one.
        if (document.activeElement === box.current) box.current?.select();
    }
    return (
        <div className="pp" ref={page} role="group" aria-label={title}>
            {!bare && <PageHead title={title} back={back} backRef={backButton} />}
            {tabbed && (
                <div className="pp__tabs">
                    <SegmentedToggle
                        size="sm"
                        value={tab!}
                        onChange={(v) => {
                            setTab(v);
                            search('');
                        }}
                        options={[...new Set(groups.map((g) => g.tab!))].map((t) => ({ value: t, label: t }))}
                    />
                </div>
            )}
            {searchable && (
                <div className="pp__search">
                    <SearchIcon size={18} />
                    <input ref={box} type="text" role="searchbox" enterKeyHint="search" placeholder={here[0]?.search ?? hint ?? 'Search'} aria-label={`Search ${title.toLowerCase()}`} value={query} onChange={(e) => search(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), box.current?.blur())} autoComplete="off" autoCorrect="off" spellCheck={false} />
                    {query && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => {
                                search('');
                                box.current?.focus();
                            }}
                        >
                            <CloseIcon size={16} />
                        </button>
                    )}
                </div>
            )}
            {searchable && (
                <span className="sr-only" role="status">
                    {searching ? (matches === 0 ? 'No matches' : plural(matches, 'match')) : ''}
                </span>
            )}
            <div className="pp__list" ref={list}>
                {intro && <p className="pp__intro">{intro}</p>}
                {shown.map((g, i) => (
                    <fieldset key={g.title ?? i}>
                        <legend className={g.title && (!tabbed || here.length > 1) ? undefined : 'sr-only'}>{g.title ?? title}</legend>
                        {g.options.map((o) => (
                            <Fragment key={o.value}>
                                {o.value === g.line && !searching && <hr className="conf-line" />}
                                {o.within ? (
                                    <div className="pp__opt pp__opt--in">
                                        <CheckIcon size={16} />
                                        <span>{o.name}</span>
                                        <small>In {o.within}</small>
                                    </div>
                                ) : (
                                    // Keeps the keyboard up while you search for several.
                                    <label className="pp__opt" onMouseDown={(e) => document.activeElement === box.current && e.preventDefault()}>
                                        <input type="checkbox" aria-label={o.name} aria-description={o.empty ? '0 gymnasts' : o.note} checked={picked.has(o.value)} onChange={() => tick(o.value)} />
                                        <span>{o.name}</span>
                                        {(o.empty || o.note) && <small>{o.empty ? '0 gymnasts' : o.note}</small>}
                                    </label>
                                )}
                            </Fragment>
                        ))}
                    </fieldset>
                ))}
                {here[0]?.body}
                {matches === 0 && !here[0]?.body && <p className="pp__none">No match for “{query.trim()}”{none && `. ${none}`}</p>}
            </div>
            <div className="pp__foot">
                {tags && on.length > 0 && (
                    <div className="pp__tags" role="group" aria-label="Picked">
                        {on.map((o) => (
                            <button key={o.value} type="button" aria-label={`Remove ${o.name}`} onClick={() => toggle(o.value)}>
                                {o.name}
                                <CloseIcon size={14} />
                            </button>
                        ))}
                    </div>
                )}
                {status}
                <div className="pp__buttons">
                    {tags && on.length > 0 && (
                        <button
                            type="button"
                            className="dl-link"
                            onClick={() => {
                                clear();
                                setQuery('');
                            }}
                        >
                            Clear picks
                        </button>
                    )}
                    <button type="button" className="pf__show" onClick={done.onClick}>
                        {done.label}
                    </button>
                </div>
            </div>
        </div>
    );
}

/** The row that opens a page of choices and says what's picked. */
export function PickRow({ label, value, says = value, open, buttonRef }: { label: string; value: ReactNode; /** The whole answer, for screen readers. */ says?: ReactNode; open: () => void; buttonRef?: (el: HTMLButtonElement | null) => void }) {
    return (
        <button type="button" ref={buttonRef} className="pf__row pf__pick" onClick={open}>
            <span>{label}</span>
            <span className="pf__picked">
                {value}
                {typeof value === 'string' && says !== value && <span className="sr-only">{says}</span>}
            </span>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
        </button>
    );
}

/** Names while they fit, then how many. */
export const pickedText = (names: string[], none: string) => (names.length === 0 ? none : names.length > 2 || names.join(', ').length > 22 ? (names.length === 1 ? names[0] : `${names.length} picked`) : names.join(', '));

/** Fills a phone's screen, over the pop-up it was opened from. Only one thing scrolls. useCloseMenu handles the Back button. */
export function FullScreen({ title, name, onClose, children }: { /** Left out when the page inside has its own. */ title?: string; name: string; /** Left out when the page inside has a Back button, so there aren't two ways out to wonder about. */ onClose?: () => void; children: ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    usePopIn(box, true);
    return createPortal(
        <div className="pf-full" ref={box}>
            <Dialog open title={title} ariaLabel={name} onClose={onClose}>
                {children}
            </Dialog>
        </div>,
        document.body
    );
}

/** Closes an open menu on a tap outside it, or Escape. On a page of choices, Escape goes back first. */
export function useCloseMenu(open: boolean, wrapRef: RefObject<HTMLElement | null>, close: () => void, { back, outside = true }: { back?: (() => void) | null; outside?: boolean } = {}) {
    const now = useRef({ close, back });
    now.current = { close, back };
    // Without `outside` it fills a phone's screen, so the phone's Back button closes it too, one page at a time.
    useBackCloses(open && !outside, close);
    useBackCloses(open && !outside && Boolean(back), back ?? undefined);
    useEffect(() => {
        if (!open) return;
        // On click, not mousedown: closing brings the tags back, and rows moving mid-tap would lose the tap.
        const onClick = (e: MouseEvent) => {
            const el = e.target as Node;
            // A tag taken off by this tap has already left the page.
            if (el.isConnected && !wrapRef.current?.contains(el)) now.current.close();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            // Close this menu only, not the pop-up it's in.
            e.stopPropagation();
            (now.current.back ?? now.current.close)();
        };
        if (outside) document.addEventListener('click', onClick, true);
        window.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('click', onClick, true);
            window.removeEventListener('keydown', onKey, true);
        };
    }, [open, outside]);
}
