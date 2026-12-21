/**
 * Minimal .xlsx reader: just the cell text of the sheets, no formatting,
 * formulas or dates. An .xlsx is a zip of XML files, and browsers can already
 * inflate and parse both, so this avoids a large spreadsheet dependency.
 */

/** Refuse to unpack anything bigger than this, so a broken or hostile file can't eat the tab's memory. */
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;

export interface Sheet {
    name: string;
    rows: string[][];
}

export async function readXlsx(buffer: ArrayBuffer): Promise<Sheet[]> {
    const zip = openZip(buffer);
    const workbook = parseXml(await zip.text('xl/workbook.xml'));
    const rels = parseXml(await zip.text('xl/_rels/workbook.xml.rels'));
    const targets = new Map(tags(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']));

    const shared = zip.has('xl/sharedStrings.xml') ? tags(parseXml(await zip.text('xl/sharedStrings.xml')), 'si').map(richText) : [];

    const sheets: Sheet[] = [];
    for (const s of tags(workbook, 'sheet')) {
        const target = targets.get(s.getAttribute('r:id') ?? '');
        if (!target) continue;
        const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
        if (!zip.has(path)) continue;
        sheets.push({ name: s.getAttribute('name') ?? '', rows: sheetRows(parseXml(await zip.text(path)), shared) });
    }
    return sheets;
}

function sheetRows(doc: Document, shared: string[]): string[][] {
    return tags(doc, 'row').map((row) => {
        const cells: string[] = [];
        for (const c of tags(row, 'c')) {
            // Empty cells are left out of the file, so place each one by its reference ("C12").
            const col = columnIndex(c.getAttribute('r')) ?? cells.length;
            while (cells.length < col) cells.push('');
            const type = c.getAttribute('t');
            const raw = tags(c, 'v')[0]?.textContent ?? '';
            cells[col] = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? richText(c) : raw;
        }
        return cells;
    });
}

function columnIndex(ref: string | null): number | null {
    const letters = ref?.match(/^[A-Z]{1,3}/)?.[0];
    if (!letters) return null;
    let n = 0;
    for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
}

/** Joins a string's formatting runs, skipping phonetic hints (<rPh>). */
function richText(el: Element): string {
    return tags(el, 't')
        .filter((t) => (t.parentNode as Element).localName !== 'rPh')
        .map((t) => t.textContent ?? '')
        .join('');
}

function tags(root: Document | Element, name: string): Element[] {
    return Array.from(root.getElementsByTagNameNS('*', name));
}

function parseXml(text: string): Document {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('Unreadable spreadsheet');
    return doc;
}

function openZip(buffer: ArrayBuffer) {
    const view = new DataView(buffer);
    const decoder = new TextDecoder();

    // The directory of files sits at the end, found by its signature.
    let end = buffer.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('Not an .xlsx file');

    const entries = new Map<string, { method: number; size: number; offset: number }>();
    let p = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
        const nameLength = view.getUint16(p + 28, true);
        entries.set(decoder.decode(new Uint8Array(buffer, p + 46, nameLength)), {
            method: view.getUint16(p + 10, true),
            size: view.getUint32(p + 20, true),
            offset: view.getUint32(p + 42, true)
        });
        p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    }

    return {
        has: (name: string) => entries.has(name),
        text: async (name: string): Promise<string> => {
            const e = entries.get(name);
            if (!e) throw new Error('Not an .xlsx file');
            const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
            const data = new Uint8Array(buffer, start, e.size);
            if (e.method === 0) return decoder.decode(data);
            return inflate(data);
        }
    };
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<string> {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const decoder = new TextDecoder();
    let out = '';
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return out + decoder.decode();
        total += value.byteLength;
        if (total > MAX_ENTRY_BYTES) {
            await reader.cancel();
            throw new Error('That file is too big');
        }
        out += decoder.decode(value, { stream: true });
    }
}
