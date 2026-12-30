import { useEffect, useState } from 'react';
import { SearchBar } from 'gymcord-design-system';
import { ScorePerson, scorePeople, setScoreAccess } from '../lib/scoreSheet';
import { useRefresh } from '../lib/refresh';
import { useToast } from './Toast';

/** Who can type in scores, for the site's owner to change. */
export function ScoreAccess() {
    const toast = useToast();
    const [people, setPeople] = useState<ScorePerson[] | null>(null);
    const [q, setQ] = useState('');
    const [found, setFound] = useState<{ q: string; people: ScorePerson[] } | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const search = q.trim();

    async function load() {
        try {
            setPeople(await scorePeople());
            setFailed(false);
        } catch {
            setFailed(true);
        }
    }
    useEffect(() => {
        load();
    }, []);
    useRefresh(load);

    useEffect(() => {
        if (search.length < 2) return setFound(null);
        let stale = false;
        const timer = setTimeout(() => {
            scorePeople(search).then(
                (list) => !stale && setFound({ q: search, people: list }),
                () => !stale && toast('Couldn’t search. Try again.', 'warning')
            );
        }, 250);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [search, toast]);

    async function change(p: ScorePerson, on: boolean) {
        setBusy(true);
        try {
            await setScoreAccess(p.id, on);
            toast(on ? `${p.name} can type in scores now` : `${p.name} can’t type in scores anymore`, 'success');
            setQ('');
            await load();
        } catch {
            toast(`Couldn’t change that for ${p.name}. Try again.`, 'warning');
        }
        setBusy(false);
    }

    const row = (p: ScorePerson) => (
        <li key={p.id} className="ad-league">
            <span className="ad-league__text">
                <span className="ad-league__name">{p.name}</span>
                <span className="ad-muted">{[p.username, p.typed > 0 && `${p.typed} typed`].filter(Boolean).join(' · ')}</span>
            </span>
            <button type="button" className={p.access ? undefined : 'ss-give'} disabled={busy} aria-label={p.access ? `Remove ${p.name}` : `Give access to ${p.name}`} onClick={() => change(p, !p.access)}>
                {p.access ? 'Remove' : 'Give access'}
            </button>
        </li>
    );

    return (
        <section className="ad-card">
            <h2>Who can type in scores</h2>
            <p className="ad-muted">
                They can add scores and fix typed ones, but can&rsquo;t change scores from Road to Nationals. They&rsquo;ll find &ldquo;Type in scores&rdquo; in the menu behind their picture.
            </p>
            <SearchBar value={q} onChange={setQ} placeholder="Name or Discord username" />
            {search.length >= 2 ? (
                found?.q === search && (found.people.length ? <ul className="ad-list">{found.people.map(row)}</ul> : <p className="ad-muted">Nobody found. They need to log in to the site once first.</p>)
            ) : failed ? (
                <p className="ad-muted">Couldn&rsquo;t load who has access. Refresh the page to try again.</p>
            ) : (
                people &&
                (people.length ? (
                    <ul className="ad-list">{people.map(row)}</ul>
                ) : (
                    <p className="ad-muted">Only you so far.</p>
                ))
            )}
        </section>
    );
}
