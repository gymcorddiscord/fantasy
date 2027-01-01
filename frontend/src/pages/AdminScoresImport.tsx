import { LoadingIndicator } from 'gymcord-design-system';
import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { api, Gymnast } from '../lib/api';
import {
    EVENT_LABELS,
    FlaggedRow,
    ParsedScoreRow,
    RowOutcome,
    approveFlaggedRow,
    classifyParsedRows,
    fetchPendingFlaggedRows,
    parseScoreImportCsv,
    rejectFlaggedRow,
    submitScoreImport
} from '../lib/scoreImport';
import { Link } from 'react-router-dom';
import { fmtScore } from '../lib/lineups';
import { rankBySearch } from '../lib/search';

function GymnastPicker({ gymnasts, onSelect }: { gymnasts: Gymnast[]; onSelect: (g: Gymnast) => void }) {
    const [query, setQuery] = useState('');

    const matches = useMemo(() => {
        if (query.trim().length < 2) return [];
        return rankBySearch(gymnasts, query).slice(0, 8);
    }, [query, gymnasts]);

    return (
        <div className="gymnast-picker">
            <input
                type="text"
                placeholder="Search gymnast by name or school"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            {matches.length > 0 && (
                <div className="gymnast-picker__list">
                    {matches.map((g) => (
                        <button
                            key={g.id}
                            type="button"
                            onClick={() => {
                                onSelect(g);
                                setQuery('');
                            }}
                        >
                            {g.firstName} {g.lastName} <span>· {g.team.shortName}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function FlaggedRowCard({
    row,
    gymnasts,
    onResolved
}: {
    row: FlaggedRow;
    gymnasts: Gymnast[];
    onResolved: (id: number) => void;
}) {
    const [selected, setSelected] = useState<Gymnast | null>(
        row.matchedGymnastId ? gymnasts.find((g) => g.id === row.matchedGymnastId) ?? null : null
    );
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function handleApprove() {
        if (!selected) return;
        setBusy(true);
        setError(null);
        try {
            await approveFlaggedRow(row, selected.id);
            onResolved(row.id);
        } catch (err: any) {
            setError(err?.message || "Couldn't add this score. Try again.");
        } finally {
            setBusy(false);
        }
    }

    async function handleReject() {
        setBusy(true);
        setError(null);
        try {
            await rejectFlaggedRow(row);
            onResolved(row.id);
        } catch (err: any) {
            setError(err?.message || "Couldn't skip this row. Try again.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="card flagged-row">
            <div className="flagged-row__meta">
                <span className={`badge ${row.reason === 'possible_duplicate' ? 'badge-warning' : 'badge-error'}`}>
                    {row.reason === 'possible_duplicate' ? 'Possible duplicate' : 'No gymnast match'}
                </span>
                <span>
                    {row.meetDate} · {EVENT_LABELS[row.event]} · {fmtScore(row.score)}
                    {row.meetName ? ` · ${row.meetName}` : ''}
                </span>
            </div>
            <p style={{ margin: '8px 0' }}>
                CSV row {row.rowNumber}: <strong>{row.gymnastName}</strong> ({row.gymnastSchool})
            </p>

            {error && (
                <div className="form-error" role="alert">
                    {error}
                </div>
            )}

            <div className="flagged-row__resolve">
                {selected ? (
                    <span className="quick-pill active">
                        {selected.firstName} {selected.lastName} · {selected.team.shortName}
                        <button type="button" className="btn-link" onClick={() => setSelected(null)} style={{ marginLeft: 8 }}>
                            change
                        </button>
                    </span>
                ) : (
                    <GymnastPicker gymnasts={gymnasts} onSelect={setSelected} />
                )}

                <div className="flagged-row__actions">
                    <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: 'auto' }}
                        disabled={!selected || busy}
                        onClick={handleApprove}
                    >
                        {busy ? 'Adding' : 'Add this score'}
                    </button>
                    <button type="button" className="btn btn-ghost" style={{ width: 'auto' }} disabled={busy} onClick={handleReject}>
                        Skip it
                    </button>
                </div>
            </div>
        </div>
    );
}

function ImportRow({ outcome }: { outcome: RowOutcome }) {
    if (outcome.kind === 'error') {
        return (
            <tr>
                <td>{outcome.rowNumber}</td>
                <td colSpan={5} style={{ color: 'var(--error)' }}>
                    {outcome.message}
                </td>
                <td>
                    <span className="badge" style={{ background: 'var(--error)', color: '#fff' }}>
                        Error
                    </span>
                </td>
            </tr>
        );
    }
    if (outcome.kind === 'excluded') {
        return (
            <tr>
                <td>{outcome.rowNumber}</td>
                <td colSpan={5} style={{ color: 'var(--text-dim)' }}>
                    {outcome.gymnastName} · {outcome.event}{' '}
                    {outcome.reason === 'all_around' ? '(all-around, not used in Fantasy)' : '(exhibition, not used in Fantasy)'}
                </td>
                <td>
                    <span className="badge badge-muted">Not used</span>
                </td>
            </tr>
        );
    }

    const row: ParsedScoreRow = outcome.row;
    return (
        <tr>
            <td>{outcome.rowNumber}</td>
            <td>{row.meetDate}</td>
            <td>{row.gymnastName}</td>
            <td>{row.gymnastSchool}</td>
            <td>{EVENT_LABELS[row.event]}</td>
            <td>{fmtScore(row.score)}</td>
            <td>
                {outcome.kind === 'ready' ? (
                    <span className="badge" style={{ background: 'var(--success)', color: '#fff' }}>
                        Week {outcome.weekNumber}
                    </span>
                ) : (
                    <span className="badge" style={{ background: 'var(--warning)', color: '#1F2937' }}>
                        {outcome.reason === 'possible_duplicate' ? 'Possible duplicate' : 'No gymnast match'}
                    </span>
                )}
            </td>
        </tr>
    );
}

export function AdminScoresImport() {
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [gymnasts, setGymnasts] = useState<Gymnast[] | null>(null);
    const [fileName, setFileName] = useState<string | null>(null);
    const [outcomes, setOutcomes] = useState<RowOutcome[] | null>(null);
    const [parseError, setParseError] = useState<string | null>(null);
    const [classifying, setClassifying] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [result, setResult] = useState<{ insertedCount: number; flaggedCount: number } | null>(null);

    const [flaggedRows, setFlaggedRows] = useState<FlaggedRow[] | null>(null);

    useEffect(() => {
        api.gymnasts()
            .then((r) => setGymnasts(r.gymnasts))
            .catch(() => setGymnasts([]));
        loadFlagged();
    }, []);

    function loadFlagged() {
        fetchPendingFlaggedRows()
            .then(setFlaggedRows)
            .catch(() => setFlaggedRows([]));
    }

    async function handleFile(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;
        setFileName(file.name);
        setResult(null);
        setParseError(null);
        setOutcomes(null);
        setClassifying(true);
        try {
            const text = await file.text();
            const { parsed, outcomes: badOutcomes } = parseScoreImportCsv(text);
            if (!gymnasts) throw new Error('Still loading gymnast data, try again in a moment.');
            const classified = await classifyParsedRows(parsed, gymnasts);
            setOutcomes([...badOutcomes, ...classified].sort((a, b) => a.rowNumber - b.rowNumber));
        } catch (err: any) {
            setParseError(err?.message || "Couldn't read this file. Check that it's a CSV.");
        } finally {
            setClassifying(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    }

    async function handleImport() {
        if (!outcomes || !fileName) return;
        setSubmitting(true);
        setParseError(null);
        try {
            const summary = await submitScoreImport(fileName, outcomes);
            setResult(summary);
            setOutcomes(null);
            loadFlagged();
        } catch {
            setParseError("The import didn't work and nothing was saved. Try again.");
        } finally {
            setSubmitting(false);
        }
    }

    const counts = useMemo(() => {
        if (!outcomes) return null;
        return {
            ready: outcomes.filter((o) => o.kind === 'ready').length,
            flagged: outcomes.filter((o) => o.kind === 'flagged').length,
            excluded: outcomes.filter((o) => o.kind === 'excluded').length,
            error: outcomes.filter((o) => o.kind === 'error').length
        };
    }, [outcomes]);

    return (
        <main className="page page--wide">
            <h1 className="page-title">Upload scores</h1>
            <p className="page-subtitle">
                Only have a few? <Link to="/admin">Type them in</Link>.
            </p>

            <div className="card">
                <p style={{ color: 'var(--text-muted)', fontSize: 14, marginTop: 0 }}>
                    Required columns: <code>meet_date, gymnast_name, gymnast_school, event, score</code>. Optional:{' '}
                    <code>meet_name, opponent, location, exhibition</code>. Use VT, UB, BB or FX for the
                    event, and home or away for the location (or leave it blank). All-around and exhibition rows are skipped.
                </p>
                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFile}
                    disabled={classifying || submitting || !gymnasts}
                />
                {classifying && <p style={{ color: 'var(--text-muted)' }}>Matching gymnasts</p>}
                {parseError && (
                    <div className="form-error" role="alert">
                        {parseError}
                    </div>
                )}

                {result && (
                    <div className="form-row" style={{ marginTop: 16 }}>
                        <p style={{ color: 'var(--success)', margin: 0 }}>
                            Imported {result.insertedCount} score{result.insertedCount === 1 ? '' : 's'}
                            {result.flaggedCount > 0
                                ? `. ${result.flaggedCount} need${result.flaggedCount === 1 ? 's' : ''} a check below.`
                                : '.'}
                        </p>
                    </div>
                )}

                {outcomes && counts && (
                    <>
                        <div className="import-summary">
                            <span className="badge" style={{ background: 'var(--success)', color: '#fff' }}>
                                {counts.ready} ready
                            </span>
                            {counts.flagged > 0 && (
                                <span className="badge" style={{ background: 'var(--warning)', color: '#1F2937' }}>
                                    {counts.flagged} to check
                                </span>
                            )}
                            {counts.excluded > 0 && <span className="badge badge-muted">{counts.excluded} not used</span>}
                            {counts.error > 0 && (
                                <span className="badge" style={{ background: 'var(--error)', color: '#fff' }}>
                                    {counts.error} errors
                                </span>
                            )}
                        </div>

                        <div className="table-scroll" style={{ marginTop: 16 }}>
                            <table className="import-table">
                                <thead>
                                    <tr>
                                        <th>Row</th>
                                        <th>Meet date</th>
                                        <th>Gymnast</th>
                                        <th>School</th>
                                        <th>Event</th>
                                        <th>Score</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {outcomes.map((o) => (
                                        <ImportRow key={o.rowNumber} outcome={o} />
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <button
                            type="button"
                            className="btn btn-primary"
                            style={{ width: 'auto', marginTop: 16 }}
                            disabled={submitting || (counts.ready === 0 && counts.flagged === 0)}
                            onClick={handleImport}
                        >
                            {submitting ? 'Importing' : `Import ${counts.ready + counts.flagged} row${counts.ready + counts.flagged === 1 ? '' : 's'}`}
                        </button>
                    </>
                )}
            </div>

            <p className="section-title">To check ({flaggedRows?.length ?? 0})</p>
            {flaggedRows === null ? (
                <div className="full-page-loader"><LoadingIndicator /></div>
            ) : flaggedRows.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>Nothing to check.</p>
            ) : (
                <div className="flagged-row-list">
                    {flaggedRows.map((row) => (
                        <FlaggedRowCard
                            key={row.id}
                            row={row}
                            gymnasts={gymnasts || []}
                            onResolved={(id) => setFlaggedRows((prev) => (prev || []).filter((r) => r.id !== id))}
                        />
                    ))}
                </div>
            )}
        </main>
    );
}
