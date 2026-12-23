import { RELEASES, type Release } from '../lib/changelog';
function formatDay(iso: string): string {
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Bugs are listed apart from what's new. An entry without any is one plain list. */
function Changes({ release: { changes = [], designFixes = [], fixes = [] } }: { release: Release }) {
    const hasBugs = designFixes.length + fixes.length > 0;
    const lists = [
        { title: 'New and changed', lines: changes },
        { title: 'Design bugs fixed', lines: designFixes },
        { title: 'Bugs fixed', lines: fixes }
    ].filter((list) => list.lines.length > 0);
    return lists.map(({ title, lines }) => (
        <section key={title}>
            {hasBugs && <h3 className="updates__kind">{title}</h3>}
            <ul>{lines.map((line) => (<li key={line}>{line}</li>))}</ul>
        </section>
    ));
}

export function Updates() {
    return (
        <main className="page page--prose">
            <h1 className="page-title">Updates</h1>
            <p className="page-subtitle">What changed in each version of Gymcord Fantasy.</p>
            <ol className="updates">
                {RELEASES.map((r) => (
                    <li key={r.version} className="updates__release">
                        <h2 className="updates__head">{r.version} <span>{formatDay(r.date)}</span></h2>
                        <Changes release={r} />
                    </li>
                ))}
            </ol>
        </main>
    );
}
