import type { Gymnast } from './api';
import { injuryLabel } from './injury';

type Cell = string | number | null;

/** Text that starts like a formula would run as one in Excel and Google Sheets. A quote in front keeps it as text. */
function cell(value: Cell): string {
    if (value === null) return '';
    if (typeof value === 'number') return String(Math.round(value * 10_000) / 10_000);
    const text = /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows as a CSV file, which Excel, Numbers and Google Sheets all open. The mark at the start tells Excel to keep accents. */
export const toCsv = (rows: Cell[][]) => `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

/** Who each gymnast is. Every spreadsheet starts with these. */
export const GYMNAST_HEADINGS = ['Name', 'School', 'Division', 'Conference', 'Class', 'Injury'];
export const gymnastCells = (g: Gymnast): Cell[] => [
    `${g.firstName} ${g.lastName}`,
    g.team.shortName,
    g.team.division,
    g.team.conference ?? null,
    g.classYear,
    g.injuryStatus && g.injuryStatus !== 'healthy' ? injuryLabel(g.injuryStatus, g.injuryNote) : null
];

/** "SEC Fans" and "draft pool" become "sec-fans-draft-pool-2026-12-23.csv". */
function fileName(parts: string[]): string {
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const words = parts.join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `${words}-${day}.csv`;
}

export function downloadFile(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves a spreadsheet with headings in the first row, and says what to tell the person, or null if they changed their mind. On an iPhone's home screen there's no downloads list, so the share menu saves it instead. */
export async function saveSpreadsheet(name: string[], rows: Cell[][]): Promise<string | null> {
    const count = rows.length - 1;
    const saved = `Saved ${count} ${count === 1 ? 'gymnast' : 'gymnasts'} as a spreadsheet`;
    const file = new File([toCsv(rows)], fileName(name), { type: 'text/csv' });
    if ((navigator as { standalone?: boolean }).standalone && navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return saved;
        } catch (e) {
            // They closed the share menu.
            if (e instanceof DOMException && e.name === 'AbortError') return null;
        }
    }
    downloadFile(file, file.name);
    return saved;
}
