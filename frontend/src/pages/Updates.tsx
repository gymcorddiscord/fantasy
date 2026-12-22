import { RELEASES } from '../lib/changelog';
function formatDay(iso: string): string {
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)));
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
                        <ul>{r.changes.map((c) => (<li key={c}>{c}</li>))}</ul>
                    </li>
                ))}
            </ol>
        </main>
    );
}
